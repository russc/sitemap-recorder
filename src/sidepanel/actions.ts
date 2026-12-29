/** Click, change, drag and hover handlers for the side panel (event delegation on #app). */
import { parseImport } from '../shared/import';
import type { PanelMsg } from '../shared/messages';
import { childPages } from '../shared/sitemap';
import type { PropertyType, Rules } from '../shared/types';
import { buildExport, download, exportBaseName } from './export';
import { call, refresh, render, store, TabName, toast } from './store';

const field = (selector: string) => document.querySelector<HTMLInputElement>(selector)!;
const value = (selector: string) => field(selector).value;

function readRulesForm(): Rules {
  const lines = (text: string, separator: string | RegExp) =>
    text
      .split(separator)
      .map((part) => part.trim())
      .filter(Boolean);

  return {
    templates: lines(value('[data-rule="templates"]'), '\n'),
    autoTemplate: field('[data-rule="autoTemplate"]').checked,
    ignoreQuery: field('[data-rule="ignoreQuery"]').checked,
    ignoredParams: lines(value('[data-rule="ignoredParams"]'), ','),
  };
}

async function runExport(kind: 'export-all' | 'export-html' | 'export-json', tabId: number) {
  store.busy = true;
  render();
  try {
    const state = (await call({ type: 'panel:getState', tabId })).state;
    if (!state?.map) return;

    const built = await buildExport(state.map, state.designSystem);
    const base = exportBaseName(state.map);
    if (kind === 'export-all') download(built.zip, `${base}.zip`, 'application/zip');
    else if (kind === 'export-html') download(built.html, `${base}.html`, 'text/html');
    else download(built.json, `${base}.json`, 'application/json');
  } catch (error) {
    toast('Export failed: ' + String(error));
  } finally {
    store.busy = false;
    render();
  }
}

// ---------------------------------------------------------------- hierarchy moves

/** Move a page; `index` counts the siblings without the page itself. */
async function movePage(origin: string, id: string, parentId: string | null, index?: number) {
  await call({ type: 'panel:movePage', origin, id, parentId, index });
}

async function nudgePage(origin: string, id: string, act: string) {
  const map = store.state?.map;
  const page = map?.pages[id];
  if (!map || !page) return;

  const siblings = childPages(map, page.parentId);
  const index = siblings.findIndex((p) => p.id === id);

  switch (act) {
    case 'page-up':
      return movePage(origin, id, page.parentId ?? null, index - 1);
    case 'page-down':
      return movePage(origin, id, page.parentId ?? null, index + 1);
    case 'page-indent':
      if (index > 0) return movePage(origin, id, siblings[index - 1].id);
      return;
    case 'page-outdent': {
      const parent = page.parentId ? map.pages[page.parentId] : undefined;
      if (!parent) return;
      const uncles = childPages(map, parent.parentId);
      const at = uncles.findIndex((p) => p.id === parent.id) + 1;
      return movePage(origin, id, parent.parentId ?? null, at);
    }
  }
}

// ---------------------------------------------------------------- clicks

export async function onClick(event: MouseEvent) {
  const button = (event.target as HTMLElement).closest<HTMLElement>('[data-act]');
  const tab = store.state?.tab;
  if (!button || !tab || !store.state) return;

  const act = button.dataset.act!;
  const id = button.dataset.id ?? '';
  const origin = tab.origin;

  // things that do not need an http(s) origin or the service worker
  if (act === 'tab') {
    store.tab = button.dataset.tab as TabName;
    render();
    return;
  }
  if (act === 'select-page') {
    store.selectedPage = id;
    render();
    return;
  }
  if (!origin) return;

  switch (act) {
    case 'select-toggle':
      await call({ type: 'panel:setSelecting', tabId: tab.id, on: !store.state.selecting });
      break;

    case 'add-page': {
      const overlay = field('[data-field="new-overlay"]').checked;
      const parentId = value('[data-field="new-parent"]') || null;
      await call({
        type: 'panel:addPage',
        tabId: tab.id,
        name: value('[data-field="new-name"]'),
        kind: overlay ? 'overlay' : 'page',
        parentId,
      });
      break;
    }

    case 'add-overlay':
      if (!store.state.page) return;
      await call({
        type: 'panel:addPage',
        tabId: tab.id,
        name: value('[data-field="overlay-name"]'),
        kind: 'overlay',
        parentId: store.state.page.id,
      });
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

    case 'comp-shot':
      await call({ type: 'panel:recaptureComponent', origin, id, tabId: tab.id });
      break;

    case 'comp-parts':
      await call({ type: 'panel:labelParts', tabId: tab.id, id });
      break;

    case 'prop-delete':
      await call({ type: 'panel:deleteProperty', origin, id, propertyId: button.dataset.prop! });
      break;

    case 'comp-delete':
      await call({ type: 'panel:deleteComponent', origin, id });
      break;

    case 'page-shot':
      await call({ type: 'panel:recapturePage', origin, id, tabId: tab.id });
      break;

    case 'page-up':
    case 'page-down':
    case 'page-indent':
    case 'page-outdent':
      await nudgePage(origin, id, act);
      break;

    case 'page-open': {
      const page = store.state.map?.pages[id];
      if (page) await chrome.tabs.update(tab.id, { url: page.url });
      return;
    }

    case 'page-repoint':
      await call({ type: 'panel:repointPage', origin, id, tabId: tab.id });
      break;

    case 'page-root':
      await call({ type: 'panel:setRoot', origin, id });
      break;

    case 'page-delete': {
      const mode = button.dataset.mode as 'cascade' | 'promote';
      const name = store.state.map?.pages[id]?.name ?? 'this page';
      const what = mode === 'cascade' ? 'its children and components' : 'its components';
      if (!confirm(`Delete "${name}" and ${what}?`)) return;
      await call({ type: 'panel:deletePage', origin, id, mode });
      break;
    }

    case 'ds-clear':
      await call({ type: 'panel:clearDesignSystem' });
      break;

    case 'learned-delete':
      await call({ type: 'panel:deleteExample', origin, id });
      break;

    case 'learned-reset':
      if (confirm('Forget everything learned on this site? Named components are kept.')) {
        await call({ type: 'panel:resetLearned', origin });
      }
      break;

    case 'rules-apply':
      store.rulesDirty = false;
      await call({ type: 'panel:setRules', origin, rules: readRulesForm() });
      toast('Rules applied; duplicate pages were merged.');
      break;

    case 'export-all':
    case 'export-html':
    case 'export-json':
      await runExport(act, tab.id);
      return;

    case 'clear':
      if (confirm(`Delete the whole map and all screenshots for ${origin}?`)) {
        await call({ type: 'panel:clear', origin });
      }
      break;
  }
  void refresh();
}

// ---------------------------------------------------------------- field changes

async function importMapFile(origin: string, input: HTMLInputElement) {
  const file = input.files?.[0];
  if (!file) return;
  try {
    const parsed = parseImport(JSON.parse(await file.text()), origin);
    if (!parsed.ok) {
      toast(parsed.error);
    } else {
      const reply = await call({ type: 'panel:import', origin, map: parsed.map });
      // a file from an export carries its design-system list; use it when none is loaded yet
      if (parsed.designSystem.length && !store.state?.designSystem.length) {
        await call({ type: 'panel:importDesignSystem', text: JSON.stringify(parsed.designSystem) });
      }
      if (reply.ok)
        toast(`Imported ${reply.count} pages and components; only missing items were added.`);
    }
  } catch (error) {
    toast('Import failed: ' + String(error));
  }
  input.value = '';
}

async function importDesignSystemFile(input: HTMLInputElement) {
  const file = input.files?.[0];
  if (!file) return;
  const reply = await call({ type: 'panel:importDesignSystem', text: await file.text() });
  if (reply.ok) toast(`Loaded ${reply.count} design-system components.`);
  input.value = '';
}

export async function onChange(event: Event) {
  const input = event.target as HTMLInputElement;
  const { state } = store;
  const tab = state?.tab;
  if (!state || !tab) return;
  const origin = tab.origin;
  const data = input.dataset;
  const checked = input.checked;

  // the rules form waits for its "Apply" button
  if (data.rule) {
    store.rulesDirty = true;
    return;
  }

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
  } else if (data.field === 'working') {
    message = { type: 'panel:setWorking', tabId: tab.id, pageId: input.value };
  } else if (data.field === 'ds-import') {
    await importDesignSystemFile(input);
  } else if (data.field === 'import' && origin) {
    await importMapFile(origin, input);
  } else if (origin) {
    message = messageForOriginField(origin, input);
  }

  if (message) await call(message);
  void refresh();
}

/** Fields that edit the map of the current site. */
function messageForOriginField(origin: string, input: HTMLInputElement): PanelMsg | null {
  const data = input.dataset;

  if (data.compName) {
    return { type: 'panel:renameComponent', origin, id: data.compName, name: input.value };
  }
  if (data.compVariant !== undefined) {
    return { type: 'panel:setVariant', origin, id: data.compVariant, variant: input.value };
  }
  if (data.compContainer !== undefined) {
    return { type: 'panel:setContainer', origin, id: data.compContainer, container: input.checked };
  }
  if (data.propName && data.comp) {
    return {
      type: 'panel:renameProperty',
      origin,
      id: data.comp,
      propertyId: data.propName,
      name: input.value,
    };
  }
  if (data.propType && data.comp) {
    return {
      type: 'panel:renameProperty',
      origin,
      id: data.comp,
      propertyId: data.propType,
      propertyType: input.value as PropertyType,
    };
  }
  if (data.compParent !== undefined && data.compParent !== '') {
    return { type: 'panel:setParent', origin, id: data.compParent, parentId: input.value || null };
  }
  if (data.renameName) {
    return { type: 'panel:renameName', origin, from: data.renameName, to: input.value };
  }
  if (data.mapName) {
    return {
      type: 'panel:setMapping',
      origin,
      name: data.mapName,
      designSystemId: input.value || undefined,
    };
  }
  if (data.override) {
    return {
      type: 'panel:setOverride',
      origin,
      id: data.override,
      designSystemId: input.value || undefined,
    };
  }
  if (data.page && store.selectedPage) {
    const patch =
      data.page === 'requiresAuth' ? { requiresAuth: input.checked } : { [data.page]: input.value };
    return { type: 'panel:updatePage', origin, id: store.selectedPage, patch };
  }
  return null;
}

// ---------------------------------------------------------------- drag and drop (page hierarchy)

let draggedId: string | null = null;

const dropTarget = (event: Event) =>
  (event.target as HTMLElement).closest<HTMLElement>('[data-drop-into], .drop-gap');

export function onDragStart(event: DragEvent) {
  const row = (event.target as HTMLElement).closest<HTMLElement>('[data-drag]');
  draggedId = row?.dataset.drag ?? null;
  if (draggedId && event.dataTransfer) {
    event.dataTransfer.effectAllowed = 'move';
    event.dataTransfer.setData('text/plain', draggedId);
  }
}

export function onDragOver(event: DragEvent) {
  const target = dropTarget(event);
  if (!draggedId || !target) return;
  event.preventDefault();
  document.querySelectorAll('.drop-hot').forEach((el) => el.classList.remove('drop-hot'));
  target.classList.add('drop-hot');
}

export function onDragEnd() {
  draggedId = null;
  document.querySelectorAll('.drop-hot').forEach((el) => el.classList.remove('drop-hot'));
}

export async function onDrop(event: DragEvent) {
  const target = dropTarget(event);
  const origin = store.state?.tab?.origin;
  const map = store.state?.map;
  const id = draggedId;
  onDragEnd();
  if (!target || !id || !origin || !map?.pages[id]) return;
  event.preventDefault();

  if (target.dataset.dropInto) {
    await movePage(origin, id, target.dataset.dropInto);
  } else {
    const parentId = target.dataset.dropParent || null;
    let index = Number(target.dataset.dropIndex);
    const page = map.pages[id];
    const siblings = childPages(map, parentId ?? undefined);
    const from = siblings.findIndex((p) => p.id === page.id);
    if (from !== -1 && from < index) index -= 1; // the page itself leaves the list first
    await movePage(origin, id, parentId, index);
  }
  void refresh();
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
