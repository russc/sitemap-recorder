/** Handles messages from the side panel: edits to the page's annotations, settings, export. */
import { deleteDocRecord } from '../shared/db';
import {
  deleteComponent,
  deleteProperty,
  emptyDoc,
  renameComponent,
  renameProperty,
  setContentArea,
  setParent,
  setVariant,
} from '../shared/doc';
import { moveExample } from '../shared/learning';
import { PanelMsg, PanelReply, PanelState, Settings } from '../shared/messages';
import { originOf, pageKeyOf } from '../shared/page-key';
import { nameKey } from '../shared/types';
import { exportPage } from './export';
import { updateLearned } from './learned';
import { applyForceOpen } from './main-world';
import { afterMutation, broadcast, pushSync, pushSyncAll, sendToTab } from './messaging';
import {
  docs,
  ensureTab,
  getDoc,
  persistTabs,
  ready,
  runtime,
  saveSettings,
  tabStates,
} from './state';

export async function activeTab(tabId?: number): Promise<chrome.tabs.Tab | undefined> {
  if (tabId) {
    try {
      return await chrome.tabs.get(tabId);
    } catch {
      return undefined;
    }
  }
  const [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
  return tab;
}

export async function panelState(tabId?: number): Promise<PanelState> {
  const tab = await activeTab(tabId);
  const origin = tab?.url ? originOf(tab.url) : null;
  const base: PanelState = {
    tab: tab?.id && tab.url ? { id: tab.id, url: tab.url, title: tab.title ?? '', origin } : null,
    settings: runtime.settings,
    selecting: false,
    doc: null,
    suggestions: [],
    exporting: runtime.exporting,
  };
  if (!tab?.id || !tab.url || !origin || !/^https?:/.test(tab.url)) return base;

  const state = ensureTab(tab.id, origin, tab.url, tab.title ?? '');
  return {
    ...base,
    selecting: state.selecting,
    doc: await getDoc(tab.url, tab.title ?? ''),
    suggestions: state.suggestions,
  };
}

const ok = async (tabId?: number): Promise<PanelReply> => ({
  ok: true,
  state: await panelState(tabId),
});
const fail = (error: string): PanelReply => ({ ok: false, error });

/** The tab whose page is being edited: the panel always shows the active tab's page. */
async function docOf(key: string) {
  const doc = docs.get(key);
  if (doc) return doc;
  const tab = await activeTab();
  return tab?.url && pageKeyOf(tab.url) === key ? getDoc(tab.url, tab.title ?? '') : undefined;
}

export async function handlePanel(msg: PanelMsg): Promise<PanelReply> {
  await ready;

  switch (msg.type) {
    case 'panel:getState':
      return ok(msg.tabId);

    case 'panel:setSelecting': {
      const tab = await activeTab(msg.tabId);
      const origin = tab?.url ? originOf(tab.url) : null;
      if (!tab?.id || !tab.url || !origin) return fail('Open an http(s) page first.');
      ensureTab(tab.id, origin, tab.url, tab.title ?? '').selecting = msg.on;
      persistTabs();
      await pushSync(tab.id);
      broadcast(pageKeyOf(tab.url));
      return ok(tab.id);
    }

    case 'panel:setSettings': {
      const before = runtime.settings;
      runtime.settings = {
        ...before,
        ...msg.settings,
        filters: { ...before.filters, ...(msg.settings.filters ?? {}) },
      } as Settings;
      await saveSettings();
      if (runtime.settings.forceOpenShadow !== before.forceOpenShadow) {
        await applyForceOpen(runtime.settings.forceOpenShadow);
      }
      await pushSyncAll();
      broadcast();
      return ok();
    }

    // ---------------------------------------------------------------- components

    case 'panel:renameComponent': {
      const doc = await docOf(msg.key);
      if (!doc) return fail('Unknown page.');
      const result = renameComponent(doc, msg.id, msg.name);
      if (!result.ok) return fail(result.error);
      const { component, previousName } = result;
      const origin = originOf(doc.url);
      if (origin && nameKey(previousName) !== nameKey(component.name)) {
        await updateLearned(origin, (l) =>
          moveExample(
            l,
            component.signature,
            previousName,
            component.name,
            Date.now(),
            component.variant,
          ),
        );
      }
      await afterMutation(doc.key);
      return ok();
    }

    case 'panel:deleteComponent': {
      const doc = await docOf(msg.key);
      if (!doc) return fail('Unknown page.');
      deleteComponent(doc, msg.id);
      await afterMutation(doc.key);
      return ok();
    }

    case 'panel:setVariant': {
      const doc = await docOf(msg.key);
      if (!doc || !setVariant(doc, msg.id, msg.variant)) return fail('Unknown component.');
      await afterMutation(doc.key);
      return ok();
    }

    case 'panel:setContentArea': {
      const doc = await docOf(msg.key);
      if (!doc || !setContentArea(doc, msg.id, msg.contentArea)) return fail('Unknown component.');
      await afterMutation(doc.key);
      return ok();
    }

    case 'panel:renameProperty': {
      const doc = await docOf(msg.key);
      if (!doc) return fail('Unknown page.');
      const result = renameProperty(doc, msg.id, msg.propertyId, {
        name: msg.name,
        type: msg.propertyType,
      });
      if (!result.ok) return fail(result.error);
      await afterMutation(doc.key);
      return ok();
    }

    case 'panel:deleteProperty': {
      const doc = await docOf(msg.key);
      if (!doc) return fail('Unknown page.');
      deleteProperty(doc, msg.id, msg.propertyId);
      await afterMutation(doc.key);
      return ok();
    }

    case 'panel:labelParts': {
      // parts are picked in select mode, so switch it on first
      const tab = await activeTab(msg.tabId);
      const origin = tab?.url ? originOf(tab.url) : null;
      if (!tab?.id || !tab.url || !origin) return fail('Open an http(s) page first.');
      const state = ensureTab(tab.id, origin, tab.url, tab.title ?? '');
      if (!state.selecting) {
        state.selecting = true;
        persistTabs();
        await pushSync(tab.id);
        broadcast(pageKeyOf(tab.url));
      }
      void sendToTab(tab.id, { type: 'parts', id: msg.id });
      return ok(tab.id);
    }

    case 'panel:setParent': {
      const doc = await docOf(msg.key);
      if (!doc) return fail('Unknown page.');
      const result = setParent(doc, msg.id, msg.parentId ?? undefined);
      if (!result.ok) return fail(result.error);
      await afterMutation(doc.key);
      return ok();
    }

    // ---------------------------------------------------------------- learning

    case 'panel:resetLearned':
      await updateLearned(msg.origin, () => []);
      await pushSyncAll();
      broadcast();
      return ok();

    case 'panel:suggestion':
      await sendToTab(msg.tabId, { type: 'suggestion', action: msg.action, ids: msg.ids });
      return { ok: true };

    case 'panel:highlight':
      void sendToTab(msg.tabId, { type: 'highlight', id: msg.id });
      return { ok: true };

    // ---------------------------------------------------------------- page

    case 'panel:clear': {
      const doc = await docOf(msg.key);
      const url = doc?.url;
      docs.delete(msg.key);
      await deleteDocRecord(msg.key);
      if (url) docs.set(msg.key, emptyDoc(url, doc?.title));
      for (const state of tabStates.values())
        if (pageKeyOf(state.url) === msg.key) state.suggestions = [];
      await afterMutation(msg.key);
      return ok();
    }

    case 'panel:rescan':
      await sendToTab(msg.tabId, { type: 'rescan' });
      return { ok: true };

    case 'panel:export': {
      const tab = await activeTab(msg.tabId);
      if (!tab?.id || !tab.url || !/^https?:/.test(tab.url))
        return fail('Open an http(s) page first.');
      if (runtime.exporting) return fail('An export is already running.');
      try {
        const result = await exportPage(tab, msg.returnData);
        return { ...(await ok(tab.id)), export: result };
      } catch (e) {
        return fail(e instanceof Error ? e.message : String(e));
      }
    }
  }
}
