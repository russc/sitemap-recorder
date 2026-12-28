/** Handles messages from the side panel (settings, edits, import, clear...). */
import { applyForceOpen } from './main-world';
import { deleteMapRecord, deleteShotBlob, getShotBlob } from '../shared/db';
import { PanelMsg, PanelReply, PanelState } from '../shared/messages';
import { originOf } from '../shared/normalize';
import {
  contextCoverage,
  ctxNodeId,
  deleteNode,
  emptyMap,
  mergeMaps,
  mergeNodes,
  rekey,
  setRoot,
} from '../shared/sitemap';
import {
  runtime,
  tabStates,
  maps,
  feeds,
  persistTimers,
  ready,
  persistTabs,
  getMap,
} from './state';
import { sendToTab, pushConfig, broadcast, afterMutation } from './messaging';
import { captureNodeShot } from './screenshots';

// ------------------------------------------------------------------ side panel

export async function activeTab(tabId?: number): Promise<chrome.tabs.Tab | undefined> {
  if (tabId) {
    try {
      return await chrome.tabs.get(tabId);
    } catch {
      return undefined;
    }
  }
  const [t] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
  return t;
}

export async function panelState(tabId?: number): Promise<PanelState> {
  const tab = await activeTab(tabId);
  const origin = tab?.url ? originOf(tab.url) : null;
  const map = origin ? await getMap(origin) : null;
  const st = tab?.id ? tabStates.get(tab.id) : undefined;
  const ctx = st && st.origin === origin ? st.ctx : null;
  return {
    tab: tab?.id ? { id: tab.id, url: tab.url ?? '', origin } : null,
    recording: origin ? !!runtime.recording[origin] : false,
    settings: runtime.settings,
    map,
    ctx,
    coverage: map && ctx ? contextCoverage(map, ctx) : null,
    feed: origin ? (feeds.get(origin) ?? []) : [],
  };
}

export function resetTabsFor(origin: string) {
  for (const [tabId, st] of tabStates) {
    if (st.origin !== origin) continue;
    st.ctx = null;
    st.pending = null;
    void sendToTab(tabId, { type: 'rescan' });
  }
  persistTabs();
}

export async function handlePanel(msg: PanelMsg): Promise<PanelReply> {
  await ready;
  switch (msg.type) {
    case 'panel:getState':
      return { state: await panelState(msg.tabId) };

    case 'panel:setRecording': {
      runtime.recording[msg.origin] = msg.on;
      await chrome.storage.local.set({ recording: runtime.recording });
      if (msg.on) resetTabsFor(msg.origin);
      await pushConfig(msg.origin);
      broadcast(msg.origin);
      return { ok: true };
    }

    case 'panel:setSettings': {
      const prev = runtime.settings;
      runtime.settings = { ...runtime.settings, ...msg.settings };
      await chrome.storage.local.set({ settings: runtime.settings });
      if (runtime.settings.forceOpenShadow !== prev.forceOpenShadow)
        await applyForceOpen(runtime.settings.forceOpenShadow);
      await pushConfig();
      return { ok: true };
    }

    case 'panel:patchElement': {
      const map = await getMap(msg.origin);
      const el = map.elements[msg.elementId];
      if (!el) return { error: 'element not found' };
      for (const [k, v] of Object.entries(msg.patch)) {
        if (v) (el as unknown as Record<string, unknown>)[k] = true;
        else delete (el as unknown as Record<string, unknown>)[k];
      }
      await afterMutation(msg.origin);
      return { ok: true };
    }

    case 'panel:patchNode': {
      const map = await getMap(msg.origin);
      const n = map.nodes[msg.nodeId];
      if (!n) return { error: 'node not found' };
      Object.assign(n, msg.patch);
      for (const k of ['name', 'notes'] as const) if (n[k] === '') delete n[k];
      for (const k of ['auth', 'requiresAuth'] as const) if (!n[k]) delete n[k];
      await afterMutation(msg.origin);
      return { ok: true };
    }

    case 'panel:mergeNodes': {
      const map = await getMap(msg.origin);
      const merged = mergeNodes(map, msg.srcId, msg.dstId);
      if (merged === map) return { error: 'can only merge two different pages' };
      maps.set(msg.origin, merged);
      resetTabsFor(msg.origin);
      await afterMutation(msg.origin);
      return { ok: true };
    }

    case 'panel:deleteNode': {
      const map = await getMap(msg.origin);
      const n = map.nodes[msg.nodeId];
      if (n?.shot) void deleteShotBlob(n.shot);
      deleteNode(map, msg.nodeId);
      resetTabsFor(msg.origin);
      await afterMutation(msg.origin);
      return { ok: true };
    }

    case 'panel:setRoot': {
      setRoot(await getMap(msg.origin), msg.nodeId);
      await afterMutation(msg.origin);
      return { ok: true };
    }

    case 'panel:recapture': {
      const tabs = await chrome.tabs.query({ active: true });
      for (const t of tabs) {
        const st = t.id ? tabStates.get(t.id) : undefined;
        if (t.id && st?.origin === msg.origin && st.ctx && ctxNodeId(st.ctx) === msg.nodeId) {
          const ok = await captureNodeShot(t.id, msg.origin, msg.nodeId, true);
          return ok ? { ok: true } : { error: 'capture failed (is the window visible?)' };
        }
      }
      return { error: 'Open that page/overlay in the active tab first, then recapture.' };
    }

    case 'panel:setRules': {
      const map = await getMap(msg.origin);
      maps.set(msg.origin, rekey(map, msg.rules));
      resetTabsFor(msg.origin);
      await afterMutation(msg.origin);
      return { ok: true };
    }

    case 'panel:deleteInterrupt': {
      const map = await getMap(msg.origin);
      delete map.interrupts[msg.id];
      void pushConfig(msg.origin);
      await afterMutation(msg.origin);
      return { ok: true };
    }

    case 'panel:import': {
      const map = await getMap(msg.origin);
      const incoming = msg.map;
      if (incoming.origin !== msg.origin)
        return { error: `Export is for ${incoming.origin}, not ${msg.origin}` };
      if (!incoming.nodes || !incoming.elements || !incoming.edges)
        return { error: 'Not a sitemap export' };
      incoming.interrupts ??= {};
      incoming.aliases ??= {};
      incoming.rules ??= map.rules;
      // shots referenced by an export only exist if they are in this browser's database
      for (const n of Object.values(incoming.nodes))
        if (n.shot && !(await getShotBlob(n.shot))) delete n.shot;
      for (const e of Object.values(incoming.elements))
        if (e.clickShot && !(await getShotBlob(e.clickShot))) delete e.clickShot;
      maps.set(msg.origin, mergeMaps(map, incoming));
      resetTabsFor(msg.origin);
      await afterMutation(msg.origin);
      void pushConfig(msg.origin);
      return { ok: true };
    }

    case 'panel:clear': {
      const map = await getMap(msg.origin);
      for (const n of Object.values(map.nodes)) if (n.shot) void deleteShotBlob(n.shot);
      for (const e of Object.values(map.elements))
        if (e.clickShot) void deleteShotBlob(e.clickShot);
      maps.set(msg.origin, emptyMap(msg.origin));
      clearTimeout(persistTimers.get(msg.origin));
      await deleteMapRecord(msg.origin);
      feeds.delete(msg.origin);
      resetTabsFor(msg.origin);
      broadcast(msg.origin);
      void pushConfig(msg.origin);
      return { ok: true };
    }

    case 'panel:rescan': {
      const tab = await activeTab();
      if (tab?.id) void sendToTab(tab.id, { type: 'rescan' });
      return { ok: true };
    }
  }
}
