/** The information architecture: adding the page to it, and the tree itself. */
import { SLOTS, SLOT_LABEL, Slot } from '../../shared/ia';
import type { IaNodeSummary } from '../../shared/ia';
import { esc } from '../html';
import { isOpen, store } from '../store';
import type { ViewContext } from './context';

interface Row {
  node: IaNodeSummary;
  depth: number;
}

/** The nodes in tree order, with how deep each one sits. */
function rowsOf(nodes: IaNodeSummary[]): Row[] {
  const ids = new Set(nodes.map((n) => n.id));
  const children = new Map<string | undefined, IaNodeSummary[]>();
  for (const node of nodes) {
    const parent = node.parentId && ids.has(node.parentId) ? node.parentId : undefined;
    children.set(parent, [...(children.get(parent) ?? []), node]);
  }
  const rows: Row[] = [];
  const walk = (parent: string | undefined, depth: number) => {
    for (const node of children.get(parent) ?? []) {
      rows.push({ node, depth });
      walk(node.id, depth + 1);
    }
  };
  walk(undefined, 0);
  return rows;
}

const indent = (depth: number) => '\u00a0\u00a0'.repeat(depth);

const hostOf = (url: string) => {
  try {
    return new URL(url).host;
  } catch {
    return url;
  }
};

/** Ids of a node and everything inside it (it cannot be moved into any of them). */
function withDescendants(nodes: IaNodeSummary[], id: string): Set<string> {
  const out = new Set([id]);
  let grew = true;
  while (grew) {
    grew = false;
    for (const n of nodes) {
      if (n.parentId && out.has(n.parentId) && !out.has(n.id)) {
        out.add(n.id);
        grew = true;
      }
    }
  }
  return out;
}

const nodeOptions = (rows: Row[], selected: string | undefined, skip?: Set<string>) =>
  rows
    .filter((r) => !skip?.has(r.node.id))
    .map(
      (r) =>
        `<option value="${esc(r.node.id)}" ${r.node.id === selected ? 'selected' : ''}>${indent(r.depth)}${esc(r.node.title)}</option>`,
    )
    .join('');

// ---------------------------------------------------------------- add this page

export function iaAddView(ctx: ViewContext): string {
  const { ia } = ctx.state;
  const form = store.iaForm;
  const rows = rowsOf(ia.nodes);
  const marked = Object.keys(ctx.doc.components).length;
  const target = form.target && ia.nodes.some((n) => n.id === form.target) ? form.target : '';
  const existing = ia.nodes.find((n) => n.id === target);

  const slotChoice = SLOTS.map((slot) => {
    const taken = existing?.[slot];
    return `<label class="row">
      <input type="radio" name="ia-slot" data-ia-form="slot" value="${slot}" ${form.slot === slot ? 'checked' : ''}>
      ${SLOT_LABEL[slot]}${taken ? ' <span class="muted small">(has a version)</span>' : ''}
    </label>`;
  }).join('');

  const newFields = target
    ? ''
    : `<div class="field">
         <label class="muted small" for="ia-title">Title of the new node</label>
         <input id="ia-title" type="text" data-ia-form="title" value="${esc(form.title)}"
                placeholder="${esc(ctx.state.tab?.title || 'Node title')}">
       </div>
       <div class="field">
         <label class="muted small" for="ia-parent">Inside</label>
         <select id="ia-parent" data-ia-form="parent">
           <option value="">Top level</option>${nodeOptions(rows, form.parent)}
         </select>
       </div>`;

  return `
    <details data-section="ia-add" ${isOpen('ia-add')}>
      <summary>Add this page to the IA</summary>
      <div class="field">
        <span class="muted small">Which version is this page?</span>
        <div class="btns">${slotChoice}</div>
      </div>
      <div class="field">
        <label class="muted small" for="ia-target">Node</label>
        <select id="ia-target" data-ia-form="target">
          <option value="">New node</option>${nodeOptions(rows, target)}
        </select>
      </div>
      ${newFields}
      <div class="btns">
        <button class="primary" data-act="ia-add" ${ctx.state.exporting || !marked ? 'disabled' : ''}
                title="Takes a picture of the whole page with the marks on it and files it in the node">
          ${ctx.state.exporting ? 'Capturing...' : 'Add page'}
        </button>
      </div>
      ${marked ? '' : '<div class="muted small">Mark something on this page first.</div>'}
    </details>`;
}

// ---------------------------------------------------------------- the tree

function slotChip(node: IaNodeSummary, slot: Slot): string {
  const version = node[slot];
  if (!version) return `<span class="chip off">${SLOT_LABEL[slot]}: empty</span>`;
  return `<span class="chip on" title="${esc(version.url)}">
      ${SLOT_LABEL[slot]}: ${esc(hostOf(version.url))}
      <button class="chip-x" data-act="ia-clear-slot" data-id="${esc(node.id)}" data-slot="${slot}"
              title="Remove the ${SLOT_LABEL[slot].toLowerCase()} version" aria-label="Remove the ${SLOT_LABEL[slot].toLowerCase()} version">&#10005;</button>
    </span>`;
}

function nodeRow(rows: Row[], all: IaNodeSummary[], { node, depth }: Row): string {
  const skip = withDescendants(all, node.id);
  return `
    <div class="item comp" style="margin-left:${depth * 14}px">
      <div class="grow stack">
        <input type="text" data-ia-name="${esc(node.id)}" value="${esc(node.title)}" placeholder="Title">
        <div class="chips">${SLOTS.map((s) => slotChip(node, s)).join('')}</div>
        <select data-ia-parent="${esc(node.id)}" title="Inside">
          <option value="">Top level</option>${nodeOptions(rows, node.parentId, skip)}
        </select>
      </div>
      <div class="stack">
        <button class="small danger" data-act="ia-delete" data-id="${esc(node.id)}" title="Remove this node (its children move up)">&#10005;</button>
      </div>
    </div>`;
}

export function iaTreeView(ctx: ViewContext): string {
  const { ia, exporting } = ctx.state;
  const rows = rowsOf(ia.nodes);
  const pictures = ia.nodes.reduce((n, node) => n + SLOTS.filter((s) => node[s]).length, 0);

  const body = rows.length
    ? `<div class="list">${rows.map((r) => nodeRow(rows, ia.nodes, r)).join('')}</div>`
    : '<div class="hint">No nodes yet. Mark a page, then use "Add this page to the IA".</div>';

  return `
    <details data-section="ia" ${isOpen('ia')}>
      <summary>Information architecture (${ia.nodes.length})</summary>
      <div class="field">
        <label class="muted small" for="ia-name">IA title</label>
        <input id="ia-name" type="text" data-ia-title value="${esc(ia.title)}">
      </div>
      ${body}
      <div class="btns">
        <button class="primary" data-act="ia-export" ${exporting || !pictures ? 'disabled' : ''}
                title="Alt+Shift+S: saves the canvas page, a JSON file and the pictures to a folder in Downloads">
          Export IA
        </button>
        <button data-act="ia-open" ${ia.nodes.length ? '' : 'disabled'}>Open canvas</button>
        <button class="danger" data-act="ia-clear" ${ia.nodes.length ? '' : 'disabled'}>Clear IA</button>
      </div>
    </details>`;
}
