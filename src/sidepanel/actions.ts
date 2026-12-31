/** Click, change and hover handlers for the side panel (event delegation on #app). */
import { parseComponentCatalog } from '../shared/catalog';
import type { PanelMsg } from '../shared/messages';
import type { ElementKind } from '../shared/types';
import { PanelTab, call, refresh, render, store, toast } from './store';
import { cardUrl } from '../viewer/link';

// ---------------------------------------------------------------- clicks

export async function onClick(event: MouseEvent) {
  const button = (event.target as HTMLElement).closest<HTMLElement>('[data-act]');
  if (!button || !store.state || button.hasAttribute('disabled')) return;
  const tab = store.state.tab;
  const doc = store.state.doc;
  const act = button.dataset.act!;
  const noPageTab = new Set([
    'canvas-new',
    'canvas-drop',
    'canvas-open',
    'canvas-export',
    'canvas-clear',
    'canvas-remove-shot',
    'canvas-delete',
    'canvas-link',
    'tab',
    'catalog-remove',
  ]);
  if (!noPageTab.has(act) && (!tab || !doc)) return;

  const id = button.dataset.id ?? '';
  const key = doc?.key ?? '';

  switch (act) {
    case 'tab':
      store.tab = button.dataset.tab as PanelTab;
      break;

    case 'select-toggle':
      await call({ type: 'panel:setSelecting', tabId: tab!.id, on: !store.state.selecting });
      break;

    case 'accept':
    case 'reject':
      await call({ type: 'panel:suggestion', tabId: tab!.id, action: act, ids: [id] });
      break;

    case 'accept-all':
    case 'reject-all':
      await call({
        type: 'panel:suggestion',
        tabId: tab!.id,
        action: act === 'accept-all' ? 'accept' : 'reject',
        ids: store.state.suggestions.map((s) => s.id),
      });
      break;

    case 'set-kind':
      await call({ type: 'panel:setKind', key, id, kind: button.dataset.kind as ElementKind });
      break;

    case 'comp-delete':
      await call({ type: 'panel:deleteComponent', key, id });
      break;

    case 'add-grouping':
      await call({ type: 'panel:createGrouping', key });
      break;

    case 'learned-reset':
      if (
        tab!.origin &&
        confirm('Forget the names learned on this site? Marked elements are kept.')
      ) {
        await call({ type: 'panel:resetLearned', origin: tab!.origin });
      }
      break;

    case 'catalog-remove':
      if (tab!.origin && confirm('Remove the imported component catalog for this site?')) {
        const reply = await call({ type: 'panel:setCatalog', origin: tab!.origin, catalog: null });
        if (reply.state) store.state = reply.state;
        toast('Catalog removed.');
        render();
      }
      break;

    case 'canvas-add':
      await addPage(tab!.id, doc!.title);
      break;

    case 'canvas-remove-shot': {
      const shot = button.dataset.shot ?? '';
      if (shot && confirm('Remove this snapshot from the card?')) {
        await call({ type: 'panel:canvasCard', id, change: { removeShot: shot } });
      }
      break;
    }

    case 'canvas-delete':
      if (confirm('Remove this card and its pictures?')) {
        await call({ type: 'panel:canvasCard', id, change: { remove: true } });
      }
      break;

    case 'canvas-export': {
      store.state.exporting = true;
      render();
      try {
        const reply = await call({ type: 'panel:canvasExport' });
        if (reply.export) {
          toast(`Saved ${reply.export.cards} cards to Downloads/${reply.export.folder}.`);
        }
      } finally {
        await refresh();
      }
      break;
    }

    case 'canvas-open':
      await call({
        type: 'panel:canvasOpen',
        canvasId: store.state.activeCanvasId,
      });
      break;

    case 'canvas-new': {
      const title = prompt('Name for the new canvas (optional):') ?? '';
      await call({ type: 'panel:canvasNew', title: title.trim() || undefined });
      break;
    }

    case 'canvas-drop': {
      const current = store.state!.canvases.find((c) => c.id === store.state!.activeCanvasId);
      if (
        current &&
        confirm(`Remove "${current.title}" and all of its cards? This cannot be undone.`)
      ) {
        await call({ type: 'panel:canvasDelete', id: current.id });
      }
      break;
    }

    case 'canvas-link': {
      const base = chrome.runtime.getURL('canvas.html');
      const url = cardUrl(base, store.state.activeCanvasId, id);
      try {
        await navigator.clipboard.writeText(url);
        toast('Link copied. It opens this canvas on the card.');
      } catch {
        toast(url);
      }
      break;
    }

    case 'canvas-clear':
      if (confirm('Remove every card and picture from the canvas?')) {
        await call({ type: 'panel:canvasClear' });
      }
      break;

    case 'clear':
      if (confirm('Remove every mark on this page?')) {
        await call({ type: 'panel:clear', key });
      }
      break;
  }
  void refresh();
}

// ---------------------------------------------------------------- field changes

export async function onChange(event: Event) {
  const input = event.target as HTMLInputElement | HTMLSelectElement;
  const { state } = store;
  const tab = state?.tab;
  const doc = state?.doc;
  if (!state || !tab) return;

  if (
    input instanceof HTMLInputElement &&
    input.type === 'file' &&
    input.hasAttribute('data-catalog-file')
  ) {
    const file = input.files?.[0];
    input.value = '';
    if (!file) return;
    if (!tab.origin) {
      toast('Open an http(s) page in the active tab first.');
      return;
    }
    try {
      const parsed = parseComponentCatalog(JSON.parse(await file.text()));
      if (!parsed.ok) {
        toast(parsed.error);
        return;
      }
      const reply = await call({
        type: 'panel:setCatalog',
        origin: tab.origin,
        catalog: parsed.catalog,
      });
      if (reply.state) store.state = reply.state;
      toast(`Imported catalog (${parsed.catalog.blocks.length} components).`);
      render();
    } catch {
      toast('Could not read that file as JSON.');
    }
    return;
  }

  const data = input.dataset;
  const checked = input instanceof HTMLInputElement ? input.checked : false;

  let message: PanelMsg | null = null;

  // Text typed into these fields is only read when a button is pressed. Redrawing the panel
  // when the field loses focus would replace that button between mouse-down and mouse-up,
  // and the click would be lost.
  if (data.addForm === 'title') {
    if (input instanceof HTMLInputElement) readForm(input);
    return;
  }
  if (data.canvasSelect !== undefined) {
    await call({ type: 'panel:canvasSelect', id: input.value });
    void refresh();
    return;
  }

  if (data.addForm) {
    readForm(input);
  } else if (data.setting) {
    message = { type: 'panel:setSettings', settings: { [data.setting]: checked } };
    if (data.setting === 'forceOpenShadow')
      toast('Reload the pages you inspect for this to take effect.');
  } else if (data.settingValue) {
    message = { type: 'panel:setSettings', settings: { [data.settingValue]: input.value } };
  } else if (doc) {
    message = messageForField(doc.key, input);
  }

  if (message) {
    const reply = await call(message);
    if (reply.state) {
      store.state = reply.state;
      render();
      return;
    }
  }
  void refresh();
}

/** Fields that edit what is marked on the current page. */
function messageForField(key: string, input: HTMLInputElement | HTMLSelectElement): PanelMsg | null {
  const data = input.dataset;

  if (data.cardName) {
    return { type: 'panel:canvasCard', id: data.cardName, change: { title: input.value } };
  }
  if (data.canvasTitle !== undefined) {
    return { type: 'panel:canvasTitle', title: input.value };
  }
  if (data.compName) {
    return { type: 'panel:renameComponent', key, id: data.compName, name: input.value };
  }
  if (data.compVariant !== undefined) {
    return { type: 'panel:setVariant', key, id: data.compVariant, variant: input.value };
  }
  if (data.compParent !== undefined) {
    return { type: 'panel:setParent', key, id: data.compParent, parentId: input.value || null };
  }
  return null;
}

// ---------------------------------------------------------------- the "Add to canvas" form

/** Keeps what was typed or chosen in the form. */
function readForm(input: HTMLInputElement | HTMLSelectElement) {
  const form = store.addForm;
  switch (input.dataset.addForm) {
    case 'target':
      form.target = input.value;
      break;
    case 'title':
      form.title = input.value;
      break;
  }
}

const renameTimers = new Map<string, ReturnType<typeof setTimeout>>();

/** Typing in the form is remembered; mark names save after a short pause. */
export function onInput(event: Event) {
  const input = event.target as HTMLInputElement;
  if (input.dataset.addForm) {
    readForm(input);
    return;
  }
  const doc = store.state?.doc;
  if (!doc || !input.dataset.compName) return;
  const id = input.dataset.compName;
  const key = doc.key;
  clearTimeout(renameTimers.get(id));
  renameTimers.set(
    id,
    setTimeout(() => {
      renameTimers.delete(id);
      void call({ type: 'panel:renameComponent', key, id, name: input.value });
    }, 400),
  );
}

async function addPage(tabId: number, pageTitle: string) {
  const form = store.addForm;
  const target = store.state!.canvas.cards.find((c) => c.id === form.target);
  const title = form.title.trim() || store.state?.tab?.title || pageTitle;
  const msg: PanelMsg = {
    type: 'panel:canvasAdd',
    tabId,
    ...(target ? { cardId: target.id } : { newCard: { title } }),
  };

  store.state!.exporting = true;
  render();
  try {
    const reply = await call(msg);
    if (reply.ok) {
      if (reply.cardId) form.target = reply.cardId;
      form.title = '';
      toast('Added to the canvas.');
    }
  } finally {
    await refresh();
  }
}

// ---------------------------------------------------------------- marks list: outline on focus

let highlighted: string | null = null;

function outlineOnPage(id: string | null, scroll: boolean) {
  const tab = store.state?.tab;
  if (!tab) return;
  highlighted = id;
  store.activeMarkId = id;
  void call({ type: 'panel:highlight', tabId: tab.id, id, scroll });
}

function highlight(id: string | null, scroll: boolean) {
  const tab = store.state?.tab;
  if (!tab) return;
  if (!id) {
    if (highlighted === null && store.activeMarkId === null) return;
    highlighted = null;
    store.activeMarkId = null;
    void call({ type: 'panel:highlight', tabId: tab.id, id: null });
    render();
    return;
  }
  if (id === highlighted && !scroll && store.activeMarkId === id) return;
  outlineOnPage(id, scroll);
  if (scroll) revealMarkRow(id);
}

/** Scroll the marks list to a row (switches to the Marks tab). */
export function revealMarkRow(id: string) {
  store.tab = 'marks';
  store.activeMarkId = id;
  render();
  requestAnimationFrame(() => {
    const root = document.getElementById('app');
    const row = root?.querySelector<HTMLElement>(`[data-highlight="${CSS.escape(id)}"]`);
    row?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  });
}

export function onMarkActivated(message: { tabId: number; id: string }) {
  if (store.state?.tab?.id !== message.tabId) return;
  highlighted = message.id;
  revealMarkRow(message.id);
}

const markRow = (target: EventTarget | null) =>
  target instanceof HTMLElement ? target.closest<HTMLElement>('[data-highlight]') : null;

const MARK_ROW_INTERACTIVE =
  'a, button, input, select, textarea, label, .field, .kinds, .btns, [data-act]';

/** Focusing a field in a mark row reveals that mark on the page without re-rendering the panel. */
export function onMarkRowFocus(event: FocusEvent) {
  const target = event.target;
  if (!(target instanceof HTMLElement) || !target.closest('input, select, textarea')) return;
  const row = markRow(target);
  if (!row) return;
  outlineOnPage(row.dataset.highlight ?? null, false);
}

export function onMarkRowFocusOut(event: FocusEvent) {
  const next = event.relatedTarget;
  if (next instanceof HTMLElement && next.closest(MARK_ROW_INTERACTIVE)) return;
  if (markRow(next)) return;
  highlight(null, false);
}