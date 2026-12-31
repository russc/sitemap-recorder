/** The page view: suggestions and the tree of what is marked on the page. */
import { ComponentTreeNode, componentTree, isPanelGroupingOutline } from '../../shared/doc';
import type { SuggestionItem } from '../../shared/messages';
import type { ElementKind } from '../../shared/types';
import { KINDS, kindIconSvg } from '../../shared/kinds';
import { componentTitle } from '../../shared/types';
import { esc } from '../html';
import { isOpen, store } from '../store';
import type { ViewContext } from './context';

const MARK_KINDS: ElementKind[] = ['component', 'property'];

// ---------------------------------------------------------------- suggestions

function markRowClass(id: string, extra = '') {
  const on = store.activeMarkId === id ? ' mark-active' : '';
  return `${extra}${on}`.trim();
}

function suggestionRow(item: SuggestionItem): string {
  const detail = item.text ? `"${item.text}"` : '';
  return `
    <div class="item ${markRowClass(item.id)}" data-highlight="${esc(item.id)}"
         style="border-left:4px solid ${KINDS[item.kind].color}">
      <div class="grow" title="${esc(detail)}">
        <span class="kind-chip" style="background:${KINDS[item.kind].color}" title="${KINDS[item.kind].label}">${kindIconSvg(item.kind, 12, '#fff')}</span>
        <b>${esc(componentTitle(item))}</b>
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
    : '<div class="muted"><p>Nothing to suggest yet. Mark some elements and look-alikes will show up here.</p></div>';

  return `
    <details data-section="suggestions" ${isOpen('suggestions')}>
      <summary>Suggestions (${items.length})</summary>
      ${body}
    </details>`;
}

// ---------------------------------------------------------------- components of the working page

function kindButtons(id: string, current: ElementKind): string {
  return `<div class="kinds">${MARK_KINDS.map((kind) => {
    const info = KINDS[kind];
    const on = kind === current;
    return `<button class="kindbtn ${on ? 'on' : ''}" data-act="set-kind" data-id="${esc(id)}" data-kind="${kind}"
              style="--kc:${info.color}" title="${info.label}" aria-pressed="${on}">
              ${kindIconSvg(kind, 14)}<span>${info.label}</span></button>`;
  }).join('')}</div>`;
}

function groupingSelectOptions(ctx: ViewContext, parentId?: string): string {
  return Object.values(ctx.doc.components)
    .filter((o) => o.kind === 'area')
    .map(
      (o) =>
        `<option value="${esc(o.id)}" ${o.id === parentId ? 'selected' : ''}>${esc(componentTitle(o))}</option>`,
    )
    .join('');
}

function parentSelect(
  ctx: ViewContext,
  c: { id: string; kind: ElementKind; parentId?: string },
): string {
  if (c.kind === 'property' || c.kind === 'area') return '';
  const options = groupingSelectOptions(ctx, c.parentId);
  return `
    <label class="field stack">
      <span class="muted small">Group</span>
      <select data-comp-parent="${esc(c.id)}" title="Nest under a grouping outline">
        <option value="" ${!c.parentId ? 'selected' : ''}>Not in a group</option>
        ${options}
      </select>
    </label>`;
}

function componentRow(ctx: ViewContext, node: ComponentTreeNode, depth = 0): string {
  const c = node.component;
  const info = KINDS[c.kind];
  const isGrouping = c.kind === 'area';
  const nested = depth > 0 ? ' mark-nested' : '';

  const row = `
    <div class="item comp ${markRowClass(c.id)}${nested}" data-highlight="${esc(c.id)}"
         style="border-left:4px solid ${info.color}">
      <div class="grow stack">
        ${
          isGrouping
            ? `<div class="muted small" style="display:flex;align-items:center;gap:6px">
                 <span class="kind-chip" style="background:${info.color}">${kindIconSvg('area', 12, '#fff')}</span>
                 Grouping outline
               </div>`
            : kindButtons(c.id, c.kind)
        }
        <input type="text" data-comp-name="${esc(c.id)}" value="${esc(c.name)}" placeholder="Name">
        ${
          c.kind === 'component'
            ? `<input type="text" data-comp-variant="${esc(c.id)}" value="${esc(c.variant ?? '')}"
                      placeholder="Variant (e.g. Horizontal)">`
            : ''
        }
        ${
          c.stale && !isPanelGroupingOutline(c)
            ? '<div class="muted small"><span class="pill bad">not found on page</span></div>'
            : ''
        }
        ${parentSelect(ctx, c)}
      </div>
      <div class="stack">
        <button class="small danger" data-act="comp-delete" data-id="${esc(c.id)}" title="Remove">&#10005;</button>
      </div>
    </div>`;

  const children = node.children.map((child) => componentRow(ctx, child, depth + 1)).join('');
  const group = isGrouping ? ' mark-group' : '';
  if (!children) return `<div class="mark-node${group}">${row}</div>`;
  return `<div class="mark-node${group}">${row}<div class="mark-children">${children}</div></div>`;
}

function marksView(ctx: ViewContext): string {
  const count = Object.keys(ctx.doc.components).length;
  const rows = componentTree(ctx.doc)
    .map((n) => componentRow(ctx, n))
    .join('');
  const hint = ctx.state.selecting
    ? 'Mark elements as components or properties. Use Add grouping outline, then choose it under Group to group siblings without a wrapper on the page.'
    : 'Press "Select", then click elements on the page to mark them.';

  return `
    <div class="tabpage">
      ${
        count
          ? `<div class="list marks-tree">${rows}</div>
             <div class="btns">
               <button type="button" data-act="add-grouping">Add grouping outline</button>
             </div>`
          : `<div class="hint"><p>${hint}</p></div>`
      }
      <div class="btns">
        <button class="danger" data-act="clear" ${count ? '' : 'disabled'}>Clear this page</button>
      </div>
    </div>`;
}

export function pageView(ctx: ViewContext): string {
  return suggestionsView(ctx) + marksView(ctx);
}
