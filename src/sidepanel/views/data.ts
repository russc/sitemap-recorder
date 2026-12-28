/** Export / import / clear. */
import { isOpen, store } from '../store';

export function dataView(): string {
  const disabled = store.busy ? 'disabled' : '';

  return `
    <details data-section="data" ${isOpen('data')}>
      <summary>Export / import</summary>
      <div class="btns">
        <button class="primary" data-act="export-all" ${disabled}>Export all (.zip)</button>
        <button data-act="export-html" ${disabled}>sitemap.html</button>
        <button data-act="export-json" ${disabled}>sitemap.json</button>
      </div>

      <div class="field">
        <label>Import a previous sitemap.json (merges only what is missing)</label>
        <input type="file" accept="application/json,.json" data-field="import">
      </div>

      <div class="btns">
        <button class="danger" data-act="clear">Clear everything for this site</button>
      </div>
    </details>`;
}
