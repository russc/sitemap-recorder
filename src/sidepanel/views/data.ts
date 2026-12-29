/** "Data" tab: export, import, URL rules and clearing. */
import { store } from '../store';
import type { ViewContext } from './context';
import { rulesView } from './rules';

export function dataView(ctx: ViewContext): string {
  const disabled = store.busy ? 'disabled' : '';

  return `
    <div class="panel-box">
      <h3>Export</h3>
      <div class="btns">
        <button class="primary" data-act="export-all" ${disabled}>Everything (.zip)</button>
        <button data-act="export-html" ${disabled}>sitemap.html</button>
        <button data-act="export-json" ${disabled}>sitemap.json</button>
      </div>
      <div class="muted small">
        The zip holds sitemap.json, the interactive sitemap.html and every screenshot.
      </div>
    </div>

    <div class="panel-box">
      <h3>Import</h3>
      <div class="field">
        <label>A previous sitemap.json (adds only what is missing)</label>
        <input type="file" accept="application/json,.json" data-field="import">
      </div>
    </div>

    ${rulesView(ctx)}

    <div class="btns">
      <button class="danger" data-act="clear">Clear everything for this site</button>
    </div>`;
}
