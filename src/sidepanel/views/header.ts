/** Top of the panel: the site, the select-mode switch and the tab bar. */
import { esc } from '../html';
import { store, TabName } from '../store';
import type { ViewContext } from './context';

const TABS: { id: TabName; label: string }[] = [
  { id: 'page', label: 'Page' },
  { id: 'structure', label: 'Structure' },
  { id: 'components', label: 'Components' },
  { id: 'learned', label: 'Learned' },
  { id: 'data', label: 'Data' },
];

export function headerView({ state, origin, map }: ViewContext): string {
  const pages = Object.keys(map.pages).length;
  const components = Object.keys(map.components).length;
  const selecting = state.selecting;

  const tabs = TABS.map(
    (tab) =>
      `<button class="tab ${store.tab === tab.id ? 'active' : ''}" data-act="tab" data-tab="${tab.id}">${tab.label}</button>`,
  ).join('');

  return `
    <div class="top">
      <div class="origin" title="${esc(origin)}">
        ${esc(origin.replace(/^https?:\/\//, ''))}
        <div class="muted small">${pages} pages &middot; ${components} components</div>
      </div>
      <button class="${selecting ? 'rec' : 'primary'}" data-act="select-toggle" title="Alt+Shift+H">
        ${selecting ? '&#9632; Stop selecting' : '&#9998; Select components'}
      </button>
    </div>
    <div class="tabs">${tabs}</div>`;
}
