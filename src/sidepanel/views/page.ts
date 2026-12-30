/** The page view: suggestions and the tree of what is marked on the page. */
import { ComponentTreeNode, componentTree } from '../../shared/doc';
import type { SuggestionItem } from '../../shared/messages';
import {
  PROPERTY_TYPES,
  componentTitle,
  type ComponentInstance,
  type ComponentProperty,
} from '../../shared/types';
import { esc } from '../html';
import { isOpen } from '../store';
import type { ViewContext } from './context';

// ---------------------------------------------------------------- suggestions

function suggestionRow(item: SuggestionItem): string {
  const detail = [item.tag, item.text ? `"${item.text}"` : ''].filter(Boolean).join(' ');
  return `
    <div class="item" data-highlight="${esc(item.id)}">
      <div class="grow" title="${esc(detail)}">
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
    : '<div class="muted">Nothing to suggest yet. Name some components and look-alikes will show up here.</div>';

  return `
    <details data-section="suggestions" ${isOpen('suggestions')}>
      <summary>Suggestions (${items.length})</summary>
      ${body}
    </details>`;
}

// ---------------------------------------------------------------- components of the working page

function propertyRow(component: ComponentInstance, property: ComponentProperty): string {
  const types = PROPERTY_TYPES.map(
    (type) =>
      `<option value="${type}" ${type === property.type ? 'selected' : ''}>${type}</option>`,
  ).join('');
  return `
    <div class="property">
      <input type="text" data-prop-name="${esc(property.id)}" data-comp="${esc(component.id)}"
             value="${esc(property.name)}" title="Property name">
      <select data-prop-type="${esc(property.id)}" data-comp="${esc(component.id)}">${types}</select>
      <button class="small danger" data-act="prop-delete" data-id="${esc(component.id)}"
              data-prop="${esc(property.id)}" title="Remove this property">&#10005;</button>
    </div>`;
}

/** Variant and the labelled parts of one component. */
function componentDetails(component: ComponentInstance): string {
  const variant = `
    <input type="text" data-comp-variant="${esc(component.id)}" value="${esc(component.variant ?? '')}"
           placeholder="Variant (e.g. Horizontal)">`;

  const area = `
    <label class="row">
      <input type="checkbox" data-comp-area="${esc(component.id)}" ${component.contentArea ? 'checked' : ''}>
      Content area
    </label>`;
  // a content area holds other components; only components have parts
  if (component.contentArea) return variant + area;

  const properties = (component.properties ?? []).map((p) => propertyRow(component, p)).join('');
  const label = component.properties?.length ? 'Edit parts' : 'Label parts';
  return `
    ${variant}
    ${area}
    ${properties ? `<div class="properties">${properties}</div>` : ''}
    <button class="small" data-act="comp-parts" data-id="${esc(component.id)}">${label}</button>`;
}

function componentRow(ctx: ViewContext, node: ComponentTreeNode, depth: number): string {
  const c = node.component;
  const others = Object.values(ctx.doc.components)
    .filter((o) => o.id !== c.id)
    .map(
      (o) =>
        `<option value="${esc(o.id)}" ${o.id === c.parentId ? 'selected' : ''}>${esc(componentTitle(o))}</option>`,
    )
    .join('');

  const row = `
    <div class="item comp" data-highlight="${esc(c.id)}" style="margin-left:${depth * 14}px">
      <div class="grow stack">
        <input type="text" data-comp-name="${esc(c.id)}" value="${esc(c.name)}">
        <div class="muted small">
          <span class="pill ${c.contentArea ? 'ok' : ''}">${c.contentArea ? 'content area' : 'component'}</span>
          &lt;${esc(c.tag)}&gt;${c.stale ? ' <span class="pill bad">not found on page</span>' : ''}
        </div>
        ${componentDetails(c)}
        <select data-comp-parent="${esc(c.id)}" title="Inside">
          <option value="">Not inside anything</option>${others}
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
    ? 'Click an outlined element on the page to name it.'
    : 'Press "Select" to outline what can be marked on the page.';

  return `
    <details data-section="marks" ${isOpen('marks')} open>
      <summary>Marked on this page (${count})</summary>
      ${count ? `<div class="list">${rows}</div>` : `<div class="hint">${hint}</div>`}
    </details>`;
}

export function pageView(ctx: ViewContext): string {
  return suggestionsView(ctx) + marksView(ctx);
}
