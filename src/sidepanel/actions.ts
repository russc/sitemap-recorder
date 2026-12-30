/** Click, change and hover handlers for the side panel (event delegation on #app). */
import type { PanelMsg } from '../shared/messages';
import type { PropertyType } from '../shared/types';
import { call, refresh, store, toast } from './store';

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

    case 'comp-parts':
      await call({ type: 'panel:labelParts', tabId: tab.id, id });
      break;

    case 'prop-delete':
      await call({ type: 'panel:deleteProperty', key, id, propertyId: button.dataset.prop! });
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

    case 'export': {
      store.state.exporting = true;
      void refresh();
      const reply = await call({ type: 'panel:export', tabId: tab.id });
      if (reply.export) {
        toast(`Saved ${reply.export.png} and ${reply.export.json} to Downloads.`);
      }
      break;
    }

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

  if (data.setting) {
    message = { type: 'panel:setSettings', settings: { [data.setting]: checked } };
    if (data.setting === 'forceOpenShadow')
      toast('Reload the pages you inspect for this to take effect.');
  } else if (data.settingValue) {
    message = { type: 'panel:setSettings', settings: { [data.settingValue]: input.value } };
  } else if (data.filter) {
    message = {
      type: 'panel:setSettings',
      settings: { filters: { [data.filter]: checked } as never },
    };
  } else if (doc) {
    message = messageForField(doc.key, input);
  }

  if (message) await call(message);
  void refresh();
}

/** Fields that edit what is marked on the current page. */
function messageForField(key: string, input: HTMLInputElement): PanelMsg | null {
  const data = input.dataset;

  if (data.compName) {
    return { type: 'panel:renameComponent', key, id: data.compName, name: input.value };
  }
  if (data.compVariant !== undefined) {
    return { type: 'panel:setVariant', key, id: data.compVariant, variant: input.value };
  }
  if (data.compArea !== undefined) {
    return { type: 'panel:setContentArea', key, id: data.compArea, contentArea: input.checked };
  }
  if (data.propName && data.comp) {
    return {
      type: 'panel:renameProperty',
      key,
      id: data.comp,
      propertyId: data.propName,
      name: input.value,
    };
  }
  if (data.propType && data.comp) {
    return {
      type: 'panel:renameProperty',
      key,
      id: data.comp,
      propertyId: data.propType,
      propertyType: input.value as PropertyType,
    };
  }
  if (data.compParent !== undefined && data.compParent !== '') {
    return { type: 'panel:setParent', key, id: data.compParent, parentId: input.value || null };
  }
  return null;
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
