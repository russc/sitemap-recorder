/** Top of the panel: the page, the select-mode switch, export and clear. */
import { esc } from '../html';
import type { ViewContext } from './context';

export function headerView({ state, doc }: ViewContext): string {
  const count = Object.keys(doc.components).length;
  const title = state.tab?.title || doc.title || doc.url;
  const exporting = state.exporting;

  return `
    <div class="top">
      <div class="origin" title="${esc(doc.url)}">
        ${esc(title)}
        <div class="muted small">${esc(doc.url.replace(/^https?:\/\//, ''))} &middot; ${count} marked</div>
      </div>
      <button class="${state.selecting ? 'rec' : 'primary'}" data-act="select-toggle" title="Alt+Shift+H">
        ${state.selecting ? '&#9632; Stop selecting' : '&#9998; Select'}
      </button>
    </div>
    <div class="btns">
      <button class="primary" data-act="export" ${exporting || !count ? 'disabled' : ''}
              title="Alt+Shift+S: saves the whole page as a picture with the marks on it, and a JSON file">
        ${exporting ? 'Exporting...' : 'Export picture + JSON'}
      </button>
      <button class="danger" data-act="clear" ${count ? '' : 'disabled'}>Clear this page</button>
    </div>`;
}
