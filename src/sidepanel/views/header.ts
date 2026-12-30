/** Top of the panel: the page, the select-mode switch and clear. */
import { esc } from '../html';
import type { ViewContext } from './context';

export function headerView({ state, doc }: ViewContext): string {
  const count = Object.keys(doc.components).length;
  const title = state.tab?.title || doc.title || doc.url;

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
      <button class="danger" data-act="clear" ${count ? '' : 'disabled'}>Clear this page</button>
    </div>`;
}
