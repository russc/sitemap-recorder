/** Node editor: rename, notes, auth flags, recapture, set start page, merge, delete. */
import { nodeLabel } from '../../shared/sitemap';
import type { MapNode } from '../../shared/types';
import { isOpen, store } from '../store';
import { esc } from '../html';
import type { ViewContext } from './context';

function option(node: MapNode, selectedId: string | null): string {
  const selected = node.id === selectedId ? 'selected' : '';
  return `<option value="${esc(node.id)}" ${selected}>${esc(nodeLabel(node))}</option>`;
}

function mergeControls(node: MapNode, pages: MapNode[]): string {
  const targets = pages.filter((p) => p.id !== node.id);
  if (node.kind !== 'page' || targets.length === 0) return '';

  return `
    <div class="btns">
      <select data-field="merge-target">
        ${targets.map((p) => option(p, null)).join('')}
      </select>
      <button data-act="node-merge" data-id="${esc(node.id)}">Merge this page into it</button>
    </div>`;
}

function editor(node: MapNode, pages: MapNode[]): string {
  const checked = (on?: boolean) => (on ? 'checked' : '');
  const screenshot = node.shot
    ? `<img class="node-shot" data-shot="${esc(node.shot)}" alt="">`
    : '<div class="muted">No screenshot yet.</div>';
  const placeholder = nodeLabel({ ...node, name: undefined });

  return `
    <div class="item stacked">
      ${screenshot}
      <div class="muted" style="word-break: break-all">${esc(node.url)}</div>

      <div class="field">
        <label>Name</label>
        <input type="text" data-node="name" value="${esc(node.name ?? '')}" placeholder="${esc(placeholder)}">
      </div>
      <div class="field">
        <label>Notes</label>
        <textarea data-node="notes">${esc(node.notes ?? '')}</textarea>
      </div>
      <label class="row">
        <input type="checkbox" data-node="auth" ${checked(node.auth)}> This is a login / auth page
      </label>
      <label class="row">
        <input type="checkbox" data-node="requiresAuth" ${checked(node.requiresAuth)}> Requires being logged in
      </label>

      <div class="btns">
        <button data-act="node-recapture" data-id="${esc(node.id)}">Recapture screenshot</button>
        ${
          node.kind === 'page'
            ? `<button data-act="node-root" data-id="${esc(node.id)}">Set as start page</button>`
            : ''
        }
        <button class="danger" data-act="node-delete" data-id="${esc(node.id)}">Delete</button>
      </div>
      ${mergeControls(node, pages)}
    </div>`;
}

export function nodesView({ map }: ViewContext): string {
  const nodes = Object.values(map.nodes).sort((a, b) => nodeLabel(a).localeCompare(nodeLabel(b)));
  const pages = nodes.filter((n) => n.kind === 'page');
  const selected = store.selectedNode ? map.nodes[store.selectedNode] : undefined;

  return `
    <details data-section="nodes" ${isOpen('nodes')}>
      <summary>Nodes</summary>
      <div class="field">
        <select data-field="node-select">
          ${nodes.map((n) => option(n, store.selectedNode)).join('')}
        </select>
      </div>
      ${selected ? editor(selected, pages) : '<div class="muted">No nodes recorded yet.</div>'}
    </details>`;
}
