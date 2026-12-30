/** Click, change and hover handlers for the side panel (event delegation on #app). */
import { PLATFORM_LABEL, Platform } from '../shared/canvas';
import type { PanelMsg } from '../shared/messages';
import type { ElementKind } from '../shared/types';
import { PanelTab, call, refresh, store, toast } from './store';
import { cardUrl } from '../viewer/link';
import { parsePlace } from './views/canvas';

// ---------------------------------------------------------------- clicks

export async function onClick(event: MouseEvent) {
  const button = (event.target as HTMLElement).closest<HTMLElement>('[data-act]');
  if (!button || !store.state || button.hasAttribute('disabled')) return;
  const tab = store.state.tab;
  const doc = store.state.doc;
  const act = button.dataset.act!;
  const canvasOnly = act === 'canvas-new' || act === 'canvas-drop' || act === 'canvas-open';
  if ((!tab || !doc) && !canvasOnly) return;

  const id = button.dataset.id ?? '';
  const key = doc?.key ?? '';

  switch (act) {
    case 'tab':
      store.tab = button.dataset.tab as PanelTab;
      break;

    case 'select-toggle':
      await call({ type: 'panel:setSelecting', tabId: tab.id, on: !store.state.selecting });
      break;

    case 'accept':
    case 'reject':
      await call({ type: 'panel:suggestion', tabId: tab.id, action: act, ids: [id] });
      break;

    case 'accept-all':
    case 'reject-all':
      await call({
        type: 'panel:suggestion',
        tabId: tab.id,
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

    case 'learned-reset':
      if (
        tab.origin &&
        confirm('Forget the names learned on this site? Marked elements are kept.')
      ) {
        await call({ type: 'panel:resetLearned', origin: tab.origin });
      }
      break;

    case 'canvas-add':
      await addPage(tab.id, doc.title);
      break;

    case 'canvas-clear-platform': {
      const platform = button.dataset.platform as Platform;
      if (confirm(`Remove the ${PLATFORM_LABEL[platform].toLowerCase()} page from this card?`)) {
        await call({ type: 'panel:canvasCard', id, change: { clearPlatform: platform } });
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
      void refresh();
      const reply = await call({ type: 'panel:canvasExport' });
      if (reply.export) {
        toast(`Saved ${reply.export.cards} cards to Downloads/${reply.export.folder}.`);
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
      const current = store.state.canvases.find((c) => c.id === store.state.activeCanvasId);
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
      if (confirm('Remove every card and picture from the canvas? The navigation tabs stay.')) {
        await call({ type: 'panel:canvasClear' });
      }
      break;

    case 'nav-add': {
      const platform = button.dataset.platform as Platform;
      const parentId = button.dataset.parent || undefined;
      const field = document.querySelector<HTMLInputElement>(
        `[data-nav-new="${platform}:${button.dataset.parent ?? ''}"]`,
      );
      if (field?.value.trim()) {
        await call({ type: 'panel:nav', platform, op: { add: { title: field.value, parentId } } });
      }
      break;
    }

    case 'nav-move':
      await call({
        type: 'panel:nav',
        platform: button.dataset.platform as Platform,
        op: { move: { id, by: button.dataset.by === '-1' ? -1 : 1 } },
      });
      break;

    case 'nav-remove':
      if (confirm('Remove this navigation item? Pages that sit in it lose that place.')) {
        await call({
          type: 'panel:nav',
          platform: button.dataset.platform as Platform,
          op: { remove: { id } },
        });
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
  const data = input.dataset;
  const checked = input.checked;

  let message: PanelMsg | null = null;

  // Text typed into these fields is only read when a button is pressed. Redrawing the panel
  // when the field loses focus would replace that button between mouse-down and mouse-up,
  // and the click would be lost.
  if (data.navNew !== undefined || data.addForm === 'title') {
    readForm(input);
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

  if (message) await call(message);
  void refresh();
}

/** Fields that edit what is marked on the current page. */
function messageForField(key: string, input: HTMLInputElement): PanelMsg | null {
  const data = input.dataset;

  if (data.cardName) {
    return { type: 'panel:canvasCard', id: data.cardName, change: { title: input.value } };
  }
  if (data.cardPlace) {
    const [id, platform] = data.cardPlace.split(':');
    const place = parsePlace(input.value) ?? null;
    return {
      type: 'panel:canvasCard',
      id,
      change: { place: { platform: platform as Platform, place } },
    };
  }
  if (data.canvasTitle !== undefined) {
    return { type: 'panel:canvasTitle', title: input.value };
  }
  if (data.navName) {
    const [platform, id] = data.navName.split(':');
    return {
      type: 'panel:nav',
      platform: platform as Platform,
      op: { rename: { id, title: input.value } },
    };
  }
  if (data.compName) {
    return { type: 'panel:renameComponent', key, id: data.compName, name: input.value };
  }
  if (data.compVariant !== undefined) {
    return { type: 'panel:setVariant', key, id: data.compVariant, variant: input.value };
  }
  if (data.compParent !== undefined && data.compParent !== '') {
    return { type: 'panel:setParent', key, id: data.compParent, parentId: input.value || null };
  }
  return null;
}

// ---------------------------------------------------------------- the "Add to canvas" form

/** Keeps what was typed or chosen in the form. */
function readForm(input: HTMLInputElement) {
  const form = store.addForm;
  switch (input.dataset.addForm) {
    case 'platform':
      form.platform = input.value as Platform;
      // the other platform has other tabs
      form.place = '';
      break;
    case 'target':
      form.target = input.value;
      break;
    case 'title':
      form.title = input.value;
      break;
    case 'place':
      form.place = input.value;
      break;
  }
}

/** Typing in the form is remembered as it happens (the panel is not redrawn while typing). */
export function onInput(event: Event) {
  const input = event.target as HTMLInputElement;
  if (input.dataset.addForm) readForm(input);
}

async function addPage(tabId: number, pageTitle: string) {
  const form = store.addForm;
  const target = store.state!.canvas.cards.find((c) => c.id === form.target);
  const title = form.title.trim() || store.state?.tab?.title || pageTitle;
  const base = {
    type: 'panel:canvasAdd' as const,
    tabId,
    platform: form.platform,
    place: parsePlace(form.place),
    ...(target ? { cardId: target.id } : { newCard: { title } }),
  };

  store.state!.exporting = true;
  void refresh();
  let reply = await call(base);
  if (reply.confirm && confirm(reply.confirm)) {
    reply = await call({ ...base, replace: true });
  }
  if (reply.ok) {
    // stay on the card, so that the other platform's page is one choice away
    if (reply.cardId) form.target = reply.cardId;
    form.title = '';
    toast(`Added to the canvas (${PLATFORM_LABEL[form.platform]}).`);
  }
}

// ---------------------------------------------------------------- hover: outline the element on the page

let highlighted: string | null = null;

function highlight(id: string | null) {
  const tab = store.state?.tab;
  if (!tab || id === highlighted) return;
  highlighted = id;
  void call({ type: 'panel:highlight', tabId: tab.id, id });
}

export function onHover(event: MouseEvent) {
  const row = (event.target as HTMLElement).closest<HTMLElement>('[data-highlight]');
  highlight(row?.dataset.highlight ?? null);
}

export function onHoverEnd() {
  highlight(null);
}
