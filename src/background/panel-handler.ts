/** Handles messages from the side panel: edits to the page's annotations, settings, export. */
import { deleteDocRecord, ensureCanvasMeta } from '../shared/db';
import {
  deleteComponent,
  emptyDoc,
  insertGrouping,
  renameComponent,
  setKind,
  setParent,
  setVariant,
} from '../shared/doc';
import { catalogSummary } from '../shared/catalog';
import { applyCatalogNesting } from '../shared/catalog-nest';
import { moveExample } from '../shared/learning';
import { catalogFor, updateCatalog } from './catalog';
import { PanelMsg, PanelReply, PanelState, Settings } from '../shared/messages';
import { originOf, pageKeyOf } from '../shared/page-key';
import { nameKey } from '../shared/types';
import { summarize } from '../shared/canvas';
import {
  addPageToCanvas,
  changeCard,
  clearCanvas,
  createCanvas,
  exportCanvas,
  getActiveCanvas,
  moveCardTo,
  openCanvas,
  removeCanvas,
  selectCanvas,
  setCanvasTitle,
} from './canvas';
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
    catalogStatus: catalogPanelStatus(origin),
    ...(await canvasPanelFields()),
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

function catalogPanelStatus(origin: string | null): PanelState['catalogStatus'] {
  if (!origin) return null;
  const catalog = catalogFor(origin);
  if (!catalog?.blocks.length) return null;
  return catalogSummary(catalog);
}

async function canvasPanelFields() {
  const meta = await ensureCanvasMeta();
  const { id, canvas } = await getActiveCanvas();
  return {
    activeCanvasId: id,
    canvases: meta.list,
    canvas: summarize(canvas, id),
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
      runtime.settings = { ...before, ...msg.settings } as Settings;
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
            component.kind,
          ),
        );
      }
      applyCatalogNesting(doc, origin ? catalogFor(origin) : null);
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

    case 'panel:setKind': {
      const doc = await docOf(msg.key);
      if (!doc?.components[msg.id]) return fail('Unknown element.');
      if (!setKind(doc, msg.id, msg.kind)) {
        return fail(
          msg.kind === 'area'
            ? 'Add a grouping outline and put this mark inside it instead.'
            : 'Could not change kind.',
        );
      }
      const component = doc.components[msg.id];
      const origin = originOf(doc.url);
      if (origin && component.kind !== 'area') {
        await updateLearned(origin, (l) =>
          moveExample(
            l,
            component.signature,
            component.name,
            component.name,
            Date.now(),
            component.variant,
            component.kind,
          ),
        );
      }
      await afterMutation(doc.key);
      return ok();
    }

    case 'panel:setParent': {
      const doc = await docOf(msg.key);
      if (!doc) return fail('Unknown page.');
      const result = setParent(doc, msg.id, msg.parentId ?? undefined);
      if (!result.ok) return fail(result.error);
      await afterMutation(doc.key);
      return ok();
    }

    case 'panel:createGrouping': {
      const doc = await docOf(msg.key);
      if (!doc) return fail('Unknown page.');
      const result = insertGrouping(doc);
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

    case 'panel:setCatalog': {
      await updateCatalog(msg.origin, msg.catalog);
      await pushSyncAll();
      broadcast();
      const tab = await activeTab();
      return ok(tab?.id);
    }

    case 'panel:suggestion':
      await sendToTab(msg.tabId, { type: 'suggestion', action: msg.action, ids: msg.ids });
      return { ok: true };

    case 'panel:highlight':
      void sendToTab(msg.tabId, { type: 'highlight', id: msg.id, scroll: msg.scroll });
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

    case 'panel:canvasAdd': {
      const tab = await activeTab(msg.tabId);
      if (!tab?.id || !tab.url || !/^https?:/.test(tab.url))
        return fail('Open an http(s) page first.');
      if (runtime.exporting) return fail('Another capture is already running.');
      try {
        const reply = await addPageToCanvas(tab, msg);
        return reply.ok ? { ...(await ok(tab.id)), cardId: reply.cardId } : reply;
      } catch (e) {
        return fail(e instanceof Error ? e.message : String(e));
      }
    }

    case 'panel:canvasCard': {
      const reply = await changeCard(msg);
      return reply.ok ? ok() : reply;
    }

    case 'panel:canvasMove':
      return moveCardTo(msg.id, msg.x, msg.y);

    case 'panel:canvasTitle':
      await setCanvasTitle(msg.title);
      return ok();

    case 'panel:canvasClear':
      await clearCanvas();
      return ok();

    case 'panel:canvasSelect': {
      const reply = await selectCanvas(msg.id);
      return reply.ok ? ok() : reply;
    }

    case 'panel:canvasNew': {
      const reply = await createCanvas(msg.title);
      return reply.ok ? ok() : reply;
    }

    case 'panel:canvasDelete': {
      const reply = await removeCanvas(msg.id);
      return reply.ok ? ok() : reply;
    }

    case 'panel:canvasExport': {
      if (runtime.exporting) return fail('Another capture is already running.');
      try {
        return { ...(await ok()), export: await exportCanvas(msg.returnData) };
      } catch (e) {
        return fail(e instanceof Error ? e.message : String(e));
      }
    }

    case 'panel:canvasOpen':
      await openCanvas(msg.canvasId, msg.cardId);
      return { ok: true };
  }
}
