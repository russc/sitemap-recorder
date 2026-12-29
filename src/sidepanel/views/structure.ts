/** "Structure" tab: the page hierarchy. Drag rows or use the arrows to re-arrange it. */
import { childPages, flattenPages } from '../../shared/sitemap';
import type { PageNode } from '../../shared/types';
import { esc } from '../html';
import { store } from '../store';
import type { ViewContext } from './context';

function countComponents(ctx: ViewContext, id: string): number {
  return Object.values(ctx.map.components).filter((c) => c.pageId === id).length;
}

function row(ctx: ViewContext, page: PageNode, depth: number): string {
  const { map } = ctx;
  const siblings = childPages(map, page.parentId);
  const index = siblings.findIndex((p) => p.id === page.id);
  const selected = store.selectedPage === page.id ? 'selected' : '';
  const isRoot = map.rootId === page.id;
  const count = countComponents(ctx, page.id);
  const disabled = (off: boolean) => (off ? 'disabled' : '');

  const move = (act: string, label: string, title: string, off: boolean) =>
    `<button class="small" data-act="${act}" data-id="${esc(page.id)}" title="${title}" ${disabled(off)}>${label}</button>`;

  return `
    <div class="drop-gap" data-drop-parent="${esc(page.parentId ?? '')}" data-drop-index="${index}"></div>
    <div class="item tree ${selected}" draggable="true" data-drag="${esc(page.id)}" data-drop-into="${esc(page.id)}"
         style="margin-left:${depth * 16}px">
      <div class="grow" data-act="select-page" data-id="${esc(page.id)}" title="${esc(page.url)}">
        ${page.kind === 'overlay' ? '<span class="pill">overlay</span>' : ''}
        <b>${esc(page.name)}</b>
        ${isRoot ? '<span class="pill ok">start</span>' : ''}
        ${page.requiresAuth ? '<span class="pill">login</span>' : ''}
        <span class="muted">${count ? count + ' components' : ''}</span>
      </div>
      ${move('page-up', '&uarr;', 'Move up', index <= 0)}
      ${move('page-down', '&darr;', 'Move down', index >= siblings.length - 1)}
      ${move('page-indent', '&rarr;', 'Make a child of the page above', index <= 0)}
      ${move('page-outdent', '&larr;', 'Move out of its parent', !page.parentId)}
    </div>`;
}

function editor(ctx: ViewContext, page: PageNode): string {
  const { map } = ctx;
  const checked = (on?: boolean) => (on ? 'checked' : '');
  const children = childPages(map, page.id).length;
  const shot = page.shot
    ? `<img class="node-shot" data-shot="${esc(page.shot)}" alt="">`
    : '<div class="muted">No screenshot yet.</div>';

  return `
    <div class="panel-box">
      ${shot}
      <div class="muted wrap small">${esc(page.url)}<br>Route: ${esc(page.route)}</div>

      <div class="field">
        <label>Name</label>
        <input type="text" data-page="name" value="${esc(page.name)}">
      </div>
      <div class="field">
        <label>Notes</label>
        <textarea data-page="notes">${esc(page.notes ?? '')}</textarea>
      </div>
      <label class="row">
        <input type="checkbox" data-page="requiresAuth" ${checked(page.requiresAuth)}> Requires being logged in
      </label>

      <div class="btns">
        <button data-act="page-open" data-id="${esc(page.id)}">Open in this tab</button>
        <button data-act="page-repoint" data-id="${esc(page.id)}" title="Use the address open in this tab for this page">
          Use this tab's address
        </button>
        ${
          page.kind === 'page'
            ? `<button data-act="page-root" data-id="${esc(page.id)}">Set as start page</button>`
            : ''
        }
      </div>
      <div class="btns">
        <button class="danger" data-act="page-delete" data-id="${esc(page.id)}" data-mode="cascade">
          Delete${children ? ' with children' : ''}
        </button>
        ${
          children
            ? `<button class="danger" data-act="page-delete" data-id="${esc(page.id)}" data-mode="promote">Delete, keep children</button>`
            : ''
        }
      </div>
    </div>`;
}

export function structureView(ctx: ViewContext): string {
  const flat = flattenPages(ctx.map);
  if (!flat.length) {
    return '<div class="hint">No pages yet. Open a page and add it from the Page tab.</div>';
  }
  if (!store.selectedPage || !ctx.map.pages[store.selectedPage]) {
    store.selectedPage = ctx.page?.id ?? flat[0].page.id;
  }
  const selected = ctx.map.pages[store.selectedPage];

  return `
    <div class="muted small">
      Drag a row onto another to make it a child, or onto a line to place it there. The arrows do the same.
    </div>
    <div class="list tree-list">
      ${flat.map(({ page, depth }) => row(ctx, page, depth)).join('')}
      <div class="drop-gap" data-drop-parent="" data-drop-index="${childPages(ctx.map, undefined).length}"></div>
    </div>
    ${selected ? editor(ctx, selected) : ''}`;
}
