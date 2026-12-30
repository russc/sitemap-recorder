/** Top of the panel: the page, open canvas and the select-mode switch. */
import { esc } from '../html';
import type { ViewContext } from './context';

export function headerView({ state, doc }: ViewContext): string {
  const title = state.tab?.title || doc.title || doc.url;

  return `
    <div class="top">
      <div class="origin" title="${esc(doc.url)}">
        <p>${esc(title)}</p>
      </div>
      <div class="header-actions">
        <button type="button" data-act="canvas-open" title="Open the canvas in a tab">Open canvas</button>
        <button type="button" class="${state.selecting ? 'rec' : 'primary'}" data-act="select-toggle" title="Alt+Shift+H">
          ${state.selecting ? '&#9632; Stop selecting' : '&#9998; Select'}
        </button>
      </div>
    </div>
`;
}
