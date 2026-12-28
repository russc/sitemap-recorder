/** Click and change handlers for the side panel (event delegation on #app). */
import { parseImport } from '../shared/import';
import type { Rules } from '../shared/types';
import { buildExport, download, exportBaseName } from './export';
import { call, refresh, render, store, toast } from './store';

const field = (selector: string) => document.querySelector<HTMLInputElement>(selector)!;

function readRulesForm(): Rules {
  const lines = (text: string, separator: string | RegExp) =>
    text
      .split(separator)
      .map((part) => part.trim())
      .filter(Boolean);

  return {
    templates: lines(field('[data-rule="templates"]').value, '\n'),
    autoTemplate: field('[data-rule="autoTemplate"]').checked,
    ignoreQuery: field('[data-rule="ignoreQuery"]').checked,
    ignoredParams: lines(field('[data-rule="ignoredParams"]').value, ','),
  };
}

async function runExport(kind: 'export-all' | 'export-html' | 'export-json', tabId: number) {
  store.busy = true;
  render();
  try {
    const map = (await call({ type: 'panel:getState', tabId })).state?.map;
    if (!map) return;

    const built = await buildExport(map);
    const base = exportBaseName(map);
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

export async function onClick(event: MouseEvent) {
  const button = (event.target as HTMLElement).closest<HTMLElement>('[data-act]');
  const tab = store.state?.tab;
  if (!button || !tab?.origin || !store.state) return;

  const origin = tab.origin;
  const id = button.dataset.id!;

  switch (button.dataset.act) {
    case 'rec':
      await call({ type: 'panel:setRecording', origin, on: !store.state.recording });
      break;

    case 'rescan':
      await call({ type: 'panel:rescan' });
      break;

    case 'el-patch': {
      const key = button.dataset.patch as 'ignored' | 'manualCovered';
      await call({ type: 'panel:patchElement', origin, elementId: id, patch: { [key]: true } });
      break;
    }

    case 'open':
      await chrome.tabs.update(tab.id, { url: button.dataset.url });
      break;

    case 'select-node':
      store.selectedNode = id;
      render();
      return;

    case 'node-recapture':
      await call({ type: 'panel:recapture', origin, nodeId: id });
      break;

    case 'node-root':
      await call({ type: 'panel:setRoot', origin, nodeId: id });
      break;

    case 'node-delete':
      if (confirm('Delete this node, its elements and its links?')) {
        await call({ type: 'panel:deleteNode', origin, nodeId: id });
      }
      break;

    case 'node-merge': {
      const target = field('[data-field="merge-target"]').value;
      const question =
        'Merge this page into the selected page? Future visits to its URL will map to the target.';
      if (target && confirm(question)) {
        await call({ type: 'panel:mergeNodes', origin, srcId: id, dstId: target });
      }
      break;
    }

    case 'int-delete':
      await call({ type: 'panel:deleteInterrupt', origin, id });
      break;

    case 'rules-apply':
      store.rulesDirty = false;
      await call({ type: 'panel:setRules', origin, rules: readRulesForm() });
      toast('Rules applied; duplicate nodes were merged.');
      break;

    case 'export-all':
    case 'export-html':
    case 'export-json':
      await runExport(button.dataset.act, tab.id);
      return;

    case 'clear':
      if (confirm(`Delete the entire recorded map and screenshots for ${origin}?`)) {
        await call({ type: 'panel:clear', origin });
      }
      break;
  }
  void refresh();
}

async function importFile(origin: string, input: HTMLInputElement) {
  const file = input.files?.[0];
  if (!file) return;

  try {
    const incoming = parseImport(JSON.parse(await file.text()));
    const reply = await call({ type: 'panel:import', origin, map: incoming });
    if (reply.ok) {
      toast(`Imported ${Object.keys(incoming.nodes).length} nodes; only missing items were added.`);
    }
  } catch (error) {
    toast('Import failed: ' + String(error));
  }
  input.value = '';
}

export async function onChange(event: Event) {
  const input = event.target as HTMLInputElement;
  const origin = store.state?.tab?.origin;
  if (!store.state) return;

  // rules form: wait for the "Apply" button
  if (input.dataset.rule) {
    store.rulesDirty = true;
    return;
  }

  if (input.dataset.setting) {
    await call({ type: 'panel:setSettings', settings: { [input.dataset.setting]: input.checked } });
    if (input.dataset.setting === 'forceOpenShadow') {
      toast('Reload the pages you want to record for this to take effect.');
    }
  } else if (input.dataset.field === 'node-select') {
    store.selectedNode = input.value;
    render();
    return;
  } else if (input.dataset.node && origin && store.selectedNode) {
    const key = input.dataset.node as 'name' | 'notes' | 'auth' | 'requiresAuth';
    const value = input.type === 'checkbox' ? input.checked : input.value;
    await call({
      type: 'panel:patchNode',
      origin,
      nodeId: store.selectedNode,
      patch: { [key]: value },
    });
  } else if (input.dataset.field === 'import' && origin) {
    await importFile(origin, input);
  }
  void refresh();
}
