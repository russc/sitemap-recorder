/** Handles messages from the side panel: page and component edits, settings, import and export support. */
import { deleteMapRecord, deleteShotBlob } from '../shared/db';
import { mergeImported } from '../shared/import';
import { deleteExample, moveExample, renameExamples, unionExamples } from '../shared/learning';
import { PanelMsg, PanelReply, PanelState, Settings } from '../shared/messages';
import { originOf } from '../shared/normalize';
import {
  addPage,
  applyRules,
  deleteComponent,
  deleteProperty,
  deletePage,
  emptyMap,
  findPageByUrl,
  movePage,
  parseDesignSystem,
  patchComponent,
  renameComponent,
  renameName,
  renameProperty,
  setVariant,
  repointPage,
  setMapping,
  setParent,
  setRoot,
  updatePage,
} from '../shared/sitemap';
import { nameKey } from '../shared/types';
import { updateLearned } from './learned';
import { afterMutation, broadcast, pushSync, pushSyncAll, sendToTab } from './messaging';
import { applyForceOpen } from './main-world';
import { capturePageShot, captureComponentShot } from './screenshots';
import {
  ensureTab,
  getMap,
  maps,
  overlaysOf,
  persistMap,
  persistTabs,
  ready,
  runtime,
  saveDesignSystem,
  saveSettings,
  saveSharedLearned,
  tabStates,
  workingPage,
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
    map: null,
    page: null,
    working: null,
    overlays: [],
    designSystem: runtime.designSystem,
    suggestions: [],
    shotsPending: runtime.shotsPending,
  };
  if (!tab?.id || !tab.url || !origin || !/^https?:/.test(tab.url)) return base;

  const state = ensureTab(tab.id, origin, tab.url, tab.title ?? '');
  const map = await getMap(origin);
  const page = findPageByUrl(map, tab.url) ?? null;
  return {
    ...base,
    selecting: state.selecting,
    map,
    page,
    working: workingPage(map, state) ?? null,
    overlays: overlaysOf(map, page ?? undefined),
    suggestions: state.suggestions,
  };
}

const ok = async (tabId?: number): Promise<PanelReply> => ({
  ok: true,
  state: await panelState(tabId),
});
const fail = (error: string): PanelReply => ({ ok: false, error });

function deleteShots(ids: (string | undefined)[]) {
  for (const id of ids) if (id) void deleteShotBlob(id);
}

/** After pages change, a tab may point at a working page that is gone. */
function resetWorkingPages(origin: string) {
  for (const state of tabStates.values())
    if (state.origin === origin) state.workingPageId = undefined;
  persistTabs();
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
      broadcast(origin);
      return ok(tab.id);
    }

    case 'panel:setWorking': {
      const state = tabStates.get(msg.tabId);
      if (!state) return fail('Unknown tab.');
      state.workingPageId = msg.pageId ?? undefined;
      persistTabs();
      await pushSync(msg.tabId);
      return ok(msg.tabId);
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
      if (runtime.settings.shareLearning && !before.shareLearning) {
        // start the shared store with everything learned so far
        for (const map of maps.values()) {
          runtime.sharedLearned = unionExamples(runtime.sharedLearned, map.learned);
        }
        await saveSharedLearned();
      }
      await pushSyncAll();
      broadcast();
      return ok();
    }

    // ---------------------------------------------------------------- pages

    case 'panel:addPage': {
      const tab = await activeTab(msg.tabId);
      const origin = tab?.url ? originOf(tab.url) : null;
      if (!tab?.id || !tab.url || !origin) return fail('Open an http(s) page first.');
      const map = await getMap(origin);
      const result = addPage(map, {
        url: tab.url,
        title: tab.title ?? '',
        name: msg.name,
        kind: msg.kind,
        parentId: msg.parentId,
        position: msg.position,
      });
      if (!result.ok) return fail(result.error);
      const state = ensureTab(tab.id, origin, tab.url, tab.title ?? '');
      state.workingPageId = msg.kind === 'overlay' ? result.page.id : undefined;
      await afterMutation(origin);
      if (result.created) void capturePageShot(tab.id, origin, result.page.id);
      return ok(tab.id);
    }

    case 'panel:updatePage': {
      const map = await getMap(msg.origin);
      const result = updatePage(map, msg.id, msg.patch);
      if (!result.ok) return fail(result.error);
      await afterMutation(msg.origin);
      return ok();
    }

    case 'panel:repointPage': {
      const tab = await activeTab(msg.tabId);
      if (!tab?.url) return fail('Open the page in the tab first.');
      const map = await getMap(msg.origin);
      const result = repointPage(map, msg.id, tab.url, tab.title);
      if (!result.ok) return fail(result.error);
      resetWorkingPages(msg.origin);
      await afterMutation(msg.origin);
      return ok(msg.tabId);
    }

    case 'panel:movePage': {
      const map = await getMap(msg.origin);
      const result = movePage(map, msg.id, msg.parentId, msg.index);
      if (!result.ok) return fail(result.error);
      await afterMutation(msg.origin);
      return ok();
    }

    case 'panel:deletePage': {
      const map = await getMap(msg.origin);
      const result = deletePage(map, msg.id, msg.mode);
      if (!result.ok) return fail(result.error);
      deleteShots(result.removedShots);
      resetWorkingPages(msg.origin);
      await afterMutation(msg.origin);
      return ok();
    }

    case 'panel:setRoot': {
      const map = await getMap(msg.origin);
      const result = setRoot(map, msg.id);
      if (!result.ok) return fail(result.error);
      await afterMutation(msg.origin);
      return ok();
    }

    case 'panel:recapturePage': {
      const tab = await activeTab(msg.tabId);
      const map = await getMap(msg.origin);
      const current = tab?.url ? findPageByUrl(map, tab.url) : undefined;
      const page = map.pages[msg.id];
      const here =
        current &&
        page &&
        (current.id === page.id || overlaysOf(map, current).some((o) => o.id === page.id));
      if (!tab?.id || !here) return fail('Open that page in the tab to re-capture it.');
      void capturePageShot(tab.id, msg.origin, msg.id, true);
      return ok(tab.id);
    }

    // ---------------------------------------------------------------- components

    case 'panel:renameComponent': {
      const map = await getMap(msg.origin);
      const result = renameComponent(map, msg.id, msg.name);
      if (!result.ok) return fail(result.error);
      const { component, previousName } = result;
      if (nameKey(previousName) !== nameKey(component.name)) {
        await updateLearned(msg.origin, (l) =>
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
      await afterMutation(msg.origin);
      return ok();
    }

    case 'panel:renameName': {
      const map = await getMap(msg.origin);
      if (!renameName(map, msg.from, msg.to)) return fail('Nothing was renamed.');
      await updateLearned(msg.origin, (l) => renameExamples(l, msg.from, msg.to));
      await afterMutation(msg.origin);
      return ok();
    }

    case 'panel:deleteComponent': {
      const map = await getMap(msg.origin);
      deleteShots([deleteComponent(map, msg.id)]);
      await afterMutation(msg.origin);
      return ok();
    }

    case 'panel:setVariant': {
      const map = await getMap(msg.origin);
      if (!setVariant(map, msg.id, msg.variant)) return fail('Unknown component.');
      await afterMutation(msg.origin);
      return ok();
    }

    case 'panel:setContainer': {
      const map = await getMap(msg.origin);
      if (!patchComponent(map, msg.id, { container: msg.container || undefined })) {
        return fail('Unknown component.');
      }
      await afterMutation(msg.origin);
      return ok();
    }

    case 'panel:renameProperty': {
      const map = await getMap(msg.origin);
      const result = renameProperty(map, msg.id, msg.propertyId, {
        name: msg.name,
        type: msg.propertyType,
      });
      if (!result.ok) return fail(result.error);
      await afterMutation(msg.origin);
      return ok();
    }

    case 'panel:deleteProperty': {
      const map = await getMap(msg.origin);
      deleteProperty(map, msg.id, msg.propertyId);
      await afterMutation(msg.origin);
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
        broadcast(origin);
      }
      void sendToTab(tab.id, { type: 'parts', id: msg.id });
      return ok(tab.id);
    }

    case 'panel:setParent': {
      const map = await getMap(msg.origin);
      const result = setParent(map, msg.id, msg.parentId ?? undefined);
      if (!result.ok) return fail(result.error);
      await afterMutation(msg.origin);
      return ok();
    }

    case 'panel:recaptureComponent': {
      const map = await getMap(msg.origin);
      if (!map.components[msg.id]) return fail('Unknown component.');
      void captureComponentShot(msg.tabId, msg.origin, msg.id);
      return ok(msg.tabId);
    }

    case 'panel:setOverride': {
      const map = await getMap(msg.origin);
      if (!patchComponent(map, msg.id, { designSystemId: msg.designSystemId }))
        return fail('Unknown component.');
      await afterMutation(msg.origin);
      return ok();
    }

    case 'panel:setMapping': {
      const map = await getMap(msg.origin);
      setMapping(map, msg.name, msg.designSystemId);
      await afterMutation(msg.origin);
      return ok();
    }

    // ---------------------------------------------------------------- design system and learning

    case 'panel:importDesignSystem': {
      let list;
      try {
        list = parseDesignSystem(msg.text);
      } catch {
        return fail('That file is not valid JSON or CSV.');
      }
      if (!list.length) return fail('No components found in the file.');
      runtime.designSystem = list;
      await saveDesignSystem();
      broadcast();
      return { ...(await ok()), count: list.length };
    }

    case 'panel:clearDesignSystem':
      runtime.designSystem = [];
      await saveDesignSystem();
      broadcast();
      return ok();

    case 'panel:deleteExample':
      await updateLearned(msg.origin, (l) => deleteExample(l, msg.id));
      await afterMutation(msg.origin);
      return ok();

    case 'panel:resetLearned':
      await updateLearned(msg.origin, () => []);
      await afterMutation(msg.origin);
      return ok();

    case 'panel:suggestion':
      await sendToTab(msg.tabId, { type: 'suggestion', action: msg.action, ids: msg.ids });
      return { ok: true };

    case 'panel:highlight':
      void sendToTab(msg.tabId, { type: 'highlight', id: msg.id });
      return { ok: true };

    // ---------------------------------------------------------------- data

    case 'panel:setRules': {
      const map = await getMap(msg.origin);
      deleteShots(applyRules(map, msg.rules));
      resetWorkingPages(msg.origin);
      await afterMutation(msg.origin);
      return ok();
    }

    case 'panel:import': {
      const map = await getMap(msg.origin);
      const result = mergeImported(map, msg.map);
      persistMap(msg.origin);
      await afterMutation(msg.origin);
      return { ...(await ok()), count: result.pages + result.components };
    }

    case 'panel:clear': {
      const map = await getMap(msg.origin);
      deleteShots([
        ...Object.values(map.pages).map((p) => p.shot),
        ...Object.values(map.components).map((c) => c.shot),
      ]);
      maps.set(msg.origin, emptyMap(msg.origin));
      await deleteMapRecord(msg.origin);
      resetWorkingPages(msg.origin);
      for (const state of tabStates.values())
        if (state.origin === msg.origin) state.suggestions = [];
      await afterMutation(msg.origin);
      return ok();
    }

    case 'panel:rescan':
      await sendToTab(msg.tabId, { type: 'rescan' });
      return { ok: true };
  }
}
