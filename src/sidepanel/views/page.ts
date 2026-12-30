/** "Page" tab: add the open page to the map, then name the components on it. */
import { componentTree, ComponentTreeNode, flattenPages } from '../../shared/sitemap';
import type { SuggestionItem } from '../../shared/messages';
import {
  PROPERTY_TYPES,
  componentTitle,
  type ComponentInstance,
  type ComponentProperty,
  type PageNode,
} from '../../shared/types';
import { esc } from '../html';
import { isOpen } from '../store';
import type { ViewContext } from './context';
import { settingsView } from './settings';

/** Options for choosing a parent page, indented by depth. */
export function parentOptions({ map }: ViewContext, selected = '', blank = 'Top level'): string {
  const rows = flattenPages(map).map(({ page, depth }) => {
    const label =
      '\u00a0\u00a0'.repeat(depth) + page.name + (page.kind === 'overlay' ? ' (overlay)' : '');
    const mark = page.id === selected ? 'selected' : '';
    return `<option value="${esc(page.id)}" ${mark}>${esc(label)}</option>`;
  });
  return `<option value="">${esc(blank)}</option>${rows.join('')}`;
}

function suggestedName(ctx: ViewContext): string {
  const tab = ctx.state.tab;
  if (tab?.title) return tab.title.slice(0, 60);
  try {
    return new URL(tab?.url ?? '').pathname.split('/').filter(Boolean).pop() ?? 'Home';
  } catch {
    return 'Home';
  }
}

// ---------------------------------------------------------------- add this page

function addPageForm(ctx: ViewContext): string {
  const url = ctx.state.tab?.url ?? '';
  return `
    <div class="panel-box">
      <h3>This page is not in the map</h3>
      <div class="muted wrap">${esc(url)}</div>
      <div class="field">
        <label>Name</label>
        <input type="text" data-field="new-name" value="${esc(suggestedName(ctx))}">
      </div>
      <div class="field">
        <label>Where it goes in the hierarchy</label>
        <select data-field="new-parent">${parentOptions(ctx, '', 'Top level (no parent)')}</select>
      </div>
      <label class="row">
        <input type="checkbox" data-field="new-overlay">
        This is an overlay (modal, drawer, popover) of the parent page
      </label>
      <div class="btns"><button class="primary" data-act="add-page">Add to the map</button></div>
    </div>`;
}

// ---------------------------------------------------------------- what to add components to

function workingPicker(ctx: ViewContext, page: PageNode): string {
  const choices: PageNode[] = [page, ...ctx.state.overlays];
  const options = choices
    .map((p) => {
      const mark = p.id === ctx.working?.id ? 'selected' : '';
      const label = p.id === page.id ? `${p.name} (whole page)` : `${p.name} (overlay)`;
      return `<option value="${esc(p.id)}" ${mark}>${esc(label)}</option>`;
    })
    .join('');

  return `
    <div class="field">
      <label>Adding components to</label>
      <select data-field="working">${options}</select>
    </div>
    <div class="btns">
      <input type="text" data-field="overlay-name" placeholder="Open a modal, name it, then add it">
      <button data-act="add-overlay">Add overlay</button>
    </div>`;
}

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
  const thumb = c.shot
    ? `<img class="thumb" data-shot="${esc(c.shot)}" alt="">`
    : '<span class="thumb empty"></span>';
  const others = Object.values(ctx.map.components)
    .filter((o) => o.pageId === c.pageId && o.id !== c.id)
    .map(
      (o) =>
        `<option value="${esc(o.id)}" ${o.id === c.parentId ? 'selected' : ''}>${esc(componentTitle(o))}</option>`,
    )
    .join('');

  const row = `
    <div class="item comp" data-highlight="${esc(c.id)}" style="margin-left:${depth * 14}px">
      ${thumb}
      <div class="grow stack">
        <input type="text" data-comp-name="${esc(c.id)}" value="${esc(c.name)}">
        <div class="muted small">
          &lt;${esc(c.tag)}&gt;${c.stale ? ' <span class="pill bad">not found on page</span>' : ''}${
            c.clipped ? ' <span class="pill">cut off</span>' : ''
          }
        </div>
        ${componentDetails(c)}
        <select data-comp-parent="${esc(c.id)}" title="Contained in">
          <option value="">Not inside another component</option>${others}
        </select>
      </div>
      <div class="stack">
        <button class="small" data-act="comp-shot" data-id="${esc(c.id)}" title="Take the screenshot again">&#128247;</button>
        <button class="small danger" data-act="comp-delete" data-id="${esc(c.id)}" title="Remove">&#10005;</button>
      </div>
    </div>`;
  return row + node.children.map((child) => componentRow(ctx, child, depth + 1)).join('');
}

function componentsView(ctx: ViewContext): string {
  const working = ctx.working;
  if (!working) return '';
  const tree = componentTree(ctx.map, working.id);
  const count = Object.values(ctx.map.components).filter((c) => c.pageId === working.id).length;
  const rows = tree.map((n) => componentRow(ctx, n, 0)).join('');
  const hint = ctx.state.selecting
    ? 'Click an outlined element on the page to name it.'
    : 'Press "Select components" to outline what can be picked on the page.';

  return `
    <details data-section="components" ${isOpen('components')}>
      <summary>Components on ${esc(working.name)} (${count})</summary>
      ${count ? `<div class="list">${rows}</div>` : `<div class="hint">${hint}</div>`}
    </details>`;
}

// ---------------------------------------------------------------- the tab

export function pageView(ctx: ViewContext): string {
  const { page } = ctx;
  if (!page) return addPageForm(ctx) + settingsView(ctx);

  const shot = page.shot
    ? `<img class="node-shot" data-shot="${esc(page.shot)}" alt="">`
    : '<div class="muted">Screenshot is being captured...</div>';

  return `
    <div class="panel-box">
      <div class="row-between">
        <b>${esc(page.name)}</b>
        <button class="small" data-act="page-shot" data-id="${esc(page.id)}">Recapture screenshot</button>
      </div>
      <div class="muted wrap small">${esc(page.url)}</div>
      ${shot}
      ${workingPicker(ctx, page)}
    </div>
    ${suggestionsView(ctx)}
    ${componentsView(ctx)}
    ${settingsView(ctx)}`;
}
