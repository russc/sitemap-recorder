/** Click, change and hover handlers for the side panel (event delegation on #app). */
import { SLOT_LABEL, Slot } from '../shared/ia';
import type { PanelMsg } from '../shared/messages';
import type { ElementKind } from '../shared/types';
import { PanelTab, call, refresh, store, toast } from './store';

// ---------------------------------------------------------------- clicks

export async function onClick(event: MouseEvent) {
  const button = (event.target as HTMLElement).closest<HTMLElement>('[data-act]');
  const tab = store.state?.tab;
  const doc = store.state?.doc;
  if (!button || !tab || !store.state || !doc || button.hasAttribute('disabled')) return;

  const act = button.dataset.act!;
  const id = button.dataset.id ?? '';
  const key = doc.key;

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

    case 'ia-add':
      await addPage(tab.id, doc.title);
      break;

    case 'ia-clear-slot': {
      const slot = button.dataset.slot as Slot;
      if (confirm(`Remove the ${SLOT_LABEL[slot].toLowerCase()} version from this node?`)) {
        await call({ type: 'panel:iaNode', id, change: { clearSlot: slot } });
      }
      break;
    }

    case 'ia-delete':
      if (confirm('Remove this node and its pictures? Nodes inside it move up a level.')) {
        await call({ type: 'panel:iaNode', id, change: { remove: true } });
      }
      break;

    case 'ia-export': {
      store.state.exporting = true;
      void refresh();
      const reply = await call({ type: 'panel:iaExport' });
      if (reply.export) {
        toast(`Saved ${reply.export.nodes} nodes to Downloads/${reply.export.folder}.`);
      }
      break;
    }

    case 'ia-open':
      await call({ type: 'panel:iaOpen' });
      break;

    case 'ia-clear':
      if (confirm('Remove every node and picture from the IA?')) {
        await call({ type: 'panel:iaClear' });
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
  const input = event.target as HTMLInputElement;
  const { state } = store;
  const tab = state?.tab;
  const doc = state?.doc;
  if (!state || !tab) return;
  const data = input.dataset;
  const checked = input.checked;

  let message: PanelMsg | null = null;

  if (data.iaForm) {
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

  if (data.iaName) {
    return { type: 'panel:iaNode', id: data.iaName, change: { title: input.value } };
  }
  if (data.iaParent !== undefined) {
    return { type: 'panel:iaNode', id: data.iaParent, change: { parentId: input.value || null } };
  }
  if (data.iaTitle !== undefined) {
    return { type: 'panel:iaTitle', title: input.value };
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

// ---------------------------------------------------------------- the IA form

/** Keeps what was typed or chosen in the "Add this page" form. */
function readForm(input: HTMLInputElement) {
  const form = store.iaForm;
  switch (input.dataset.iaForm) {
    case 'slot':
      form.slot = input.value as Slot;
      break;
    case 'target':
      form.target = input.value;
      break;
    case 'title':
      form.title = input.value;
      break;
    case 'parent':
      form.parent = input.value;
      break;
  }
}

/** Typing in the form is remembered as it happens (the panel is not redrawn while typing). */
export function onInput(event: Event) {
  const input = event.target as HTMLInputElement;
  if (input.dataset.iaForm) readForm(input);
}

async function addPage(tabId: number, pageTitle: string) {
  const form = store.iaForm;
  const ia = store.state!.ia;
  const target = ia.nodes.find((n) => n.id === form.target);
  const title = form.title.trim() || store.state?.tab?.title || pageTitle;
  const base = {
    type: 'panel:iaAdd' as const,
    tabId,
    slot: form.slot,
    ...(target
      ? { nodeId: target.id }
      : { newNode: { title, parentId: form.parent || undefined } }),
  };

  store.state!.exporting = true;
  void refresh();
  let reply = await call(base);
  if (reply.confirm && confirm(reply.confirm)) {
    reply = await call({ ...base, replace: true });
  }
  if (reply.ok) {
    // the next page usually becomes a new node, or the other slot of this one
    // stay on the node, so that the other slot is one choice away
    if (reply.nodeId) form.target = reply.nodeId;
    form.title = '';
    toast(`Added to the IA (${SLOT_LABEL[form.slot]}).`);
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
