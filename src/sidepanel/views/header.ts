/** Top of the panel: record button, settings toggles, and the site-wide summary. */
import { siteCoverage } from '../../shared/sitemap';
import { esc, percentOf, progressBar } from '../html';
import type { ViewContext } from './context';

export function headerView({ state, origin }: ViewContext): string {
  const { settings, recording } = state;
  const checked = (on: boolean) => (on ? 'checked' : '');

  return `
    <div class="top">
      <div class="origin" title="${esc(origin)}">${esc(origin.replace(/^https?:\/\//, ''))}</div>
      <button class="${recording ? 'rec' : 'primary'}" data-act="rec">
        ${recording ? '&#9632; Pause recording' : '&#9679; Start recording'}
      </button>
    </div>

    <div class="toggles">
      <label>
        <input type="checkbox" data-setting="heatmap" ${checked(settings.heatmap)}>
        Heatmap <span class="muted">(Alt+Shift+H)</span>
      </label>
      <label title="New pages you record get requiresAuth=true">
        <input type="checkbox" data-setting="loggedIn" ${checked(settings.loggedIn)}>
        I am logged in
      </label>
      <label title="Patches attachShadow so closed shadow roots can be recorded. Reload pages after changing.">
        <input type="checkbox" data-setting="forceOpenShadow" ${checked(settings.forceOpenShadow)}>
        Force open shadow roots
      </label>
    </div>`;
}

export function summaryView({ map, index }: ViewContext): string {
  const nodes = Object.values(map.nodes);
  const pageCount = nodes.filter((n) => n.kind === 'page').length;
  const overlayCount = nodes.length - pageCount;
  const coverage = siteCoverage(map, index);
  const percent = percentOf(coverage.resolved, coverage.total);

  const card = (value: number, label: string) =>
    `<div class="card"><b>${value}</b><span>${label}</span></div>`;

  return `
    <div class="cards">
      ${card(pageCount, 'pages')}
      ${card(overlayCount, 'overlays')}
      ${card(Object.keys(map.edges).length, 'links')}
      ${card(Object.keys(map.elements).length, 'elements')}
    </div>

    <div>
      <b>Site coverage:</b> ${coverage.resolved}/${coverage.total} elements (${percent.toFixed(0)}%)
      <span class="muted">&middot; ${coverage.unseen} unseen &middot; ${coverage.ignored} ignored</span>
      ${progressBar(percent)}
    </div>`;
}
