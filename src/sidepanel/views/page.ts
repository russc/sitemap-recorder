/** The page view: suggestions and the tree of what is marked on the page. */
import { ComponentTreeNode, componentTree } from '../../shared/doc';
import type { SuggestionItem } from '../../shared/messages';
import type { ElementKind } from '../../shared/types';
import { KINDS, KIND_ORDER, kindIconSvg } from '../../shared/kinds';
import { componentTitle } from '../../shared/types';
import { esc } from '../html';
import { isOpen } from '../store';
import type { ViewContext } from './context';

// ---------------------------------------------------------------- suggestions

function suggestionRow(item: SuggestionItem): string {
  const detail = [item.tag, item.text ? `"${item.text}"` : ''].filter(Boolean).join(' ');
  return `
    <div class="item" data-highlight="${esc(item.id)}" style="border-left:4px solid ${KINDS[item.kind].color}">
      <div class="grow" title="${esc(detail)}">
        <span class="kind-chip" style="background:${KINDS[item.kind].color}" title="${KINDS[item.kind].label}">${kindIconSvg(item.kind, 12, '#fff')}</span>
        <b>${esc(item.name)}</b>${item.variant ? ` <span class="pill">${esc(item.variant)}</span>` : ''}
        <span class="pill ${item.confidence === 'high' ? 'ok' : ''}">${item.confidence}</span>
        <span class="muted">${esc(detail)}</span>
      </div>
      <button class="small" data-act="accept" data-id="${esc(item.id)}" title="Accept">&#10003;</button>
      <button class="small" data-act="reject" data-id="${esc(item.id)}" title="Not this">&#10005;</button>
    </div>`;
}

function suggestionsView(ctx: ViewContext): string {
  const items = ctx.state.suggestions;
  if (!ctx.state.selecting) return '';
  const body = items.length
    ? `<div class="btns">
         <button class="primary" data-act="accept-all">Accept all (${items.length})</button>
         <button data-act="reject-all">Reject all</button>
       </div>
       <div class="list">${items.map(suggestionRow).join('')}</div>`
    : '<div class="muted">Nothing to suggest yet. Mark some elements and look-alikes will show up here.</div>';

  return `
    <details data-section="suggestions" ${isOpen('suggestions')}>
      <summary>Suggestions (${items.length})</summary>
      ${body}
    </details>`;
}

// ---------------------------------------------------------------- components of the working page

/** The three kind buttons of a row: the current one is filled with its colour. */
function kindButtons(id: string, current: ElementKind): string {
  return `<div class="kinds">${KIND_ORDER.map((kind) => {
    const info = KINDS[kind];
    const on = kind === current;
    return `<button class="kindbtn ${on ? 'on' : ''}" data-act="set-kind" data-id="${esc(id)}" data-kind="${kind}"
              style="--kc:${info.color}" title="${info.label}" aria-pressed="${on}">
              ${kindIconSvg(kind, 14)}<span>${info.label}</span></button>`;
  }).join('')}</div>`;
}

function componentRow(ctx: ViewContext, node: ComponentTreeNode, depth: number): string {
  const c = node.component;
  const info = KINDS[c.kind];
  // only content areas and components can hold things
  const holders = Object.values(ctx.doc.components)
    .filter((o) => o.id !== c.id && o.kind !== 'property')
    .map(
      (o) =>
        `<option value="${esc(o.id)}" ${o.id === c.parentId ? 'selected' : ''}>${esc(componentTitle(o))}</option>`,
    )
    .join('');

  const row = `
    <div class="item comp" data-highlight="${esc(c.id)}"
         style="margin-left:${depth * 14}px;border-left:4px solid ${info.color}">
      <div class="grow stack">
        ${kindButtons(c.id, c.kind)}
        <input type="text" data-comp-name="${esc(c.id)}" value="${esc(c.name)}" placeholder="Name">
        ${
          c.kind === 'component'
            ? `<input type="text" data-comp-variant="${esc(c.id)}" value="${esc(c.variant ?? '')}"
                      placeholder="Variant (e.g. Horizontal)">`
            : ''
        }
        <div class="muted small">
          &lt;${esc(c.tag)}&gt;${c.stale ? ' <span class="pill bad">not found on page</span>' : ''}
        </div>
        <select data-comp-parent="${esc(c.id)}" title="Inside">
          <option value="">Not inside anything</option>${holders}
        </select>
      </div>
      <div class="stack">
        <button class="small danger" data-act="comp-delete" data-id="${esc(c.id)}" title="Remove">&#10005;</button>
      </div>
    </div>`;
  return row + node.children.map((child) => componentRow(ctx, child, depth + 1)).join('');
}

function marksView(ctx: ViewContext): string {
  const count = Object.keys(ctx.doc.components).length;
  const rows = componentTree(ctx.doc)
    .map((n) => componentRow(ctx, n, 0))
    .join('');
  const hint = ctx.state.selecting
    ? 'Click any element on the page and say whether it is a content area, a component or a property.'
    : 'Press "Select", then click elements on the page to mark them.';

  return `
    <details data-section="marks" ${isOpen('marks')} open>
      <summary>Marked on this page (${count})</summary>
      ${count ? `<div class="list">${rows}</div>` : `<div class="hint">${hint}</div>`}
    </details>`;
}

export function pageView(ctx: ViewContext): string {
  return suggestionsView(ctx) + marksView(ctx);
}
