/** Settings: select mode and learning. */
import { esc } from '../html';
import type { ViewContext } from './context';

export function settingsView(ctx: ViewContext): string {
  const { settings, catalogStatus, tab } = ctx.state;
  const checked = (on: boolean) => (on ? 'checked' : '');
  const origin = tab?.origin;
  const catalogBlock =
    origin ?
      `
      <h3>Component catalog (this site)</h3>
      <p class="muted">Import a JSON file listing component names and property hints for <code>${esc(origin)}</code>.</p>
      ${
        catalogStatus ?
          `<p class="catalog-status">${catalogStatus.count} component${catalogStatus.count === 1 ? '' : 's'} (${esc(catalogStatus.preview)})</p>`
        : '<p class="muted">No catalog imported for this site.</p>'
      }
      <div class="btns">
        <label class="catalog-file-btn">
          Import catalog…
          <input
            type="file"
            accept=".json,application/json"
            data-catalog-file
            class="catalog-file-input"
          />
        </label>
        ${
          catalogStatus ?
            '<button type="button" data-act="catalog-remove">Remove catalog</button>'
          : ''
        }
      </div>
    `
    : '';
  return `
    <div class="tabpage">
      <h3>Select mode</h3>
      <div class="field">
        <label>Show suggestions with at least this confidence</label>
        <select data-setting-value="minConfidence">
          <option value="medium" ${settings.minConfidence === 'medium' ? 'selected' : ''}>Medium (more guesses)</option>
          <option value="high" ${settings.minConfidence === 'high' ? 'selected' : ''}>High (only close matches)</option>
        </select>
      </div>

      <div class="btns">
        <button data-act="learned-reset" title="Forget the names the suggestions were learned from on this site">Forget learned names</button>
      </div>
      <label class="row" title="Patches attachShadow so closed shadow roots can be inspected. Reload pages after changing.">
        <input type="checkbox" data-setting="forceOpenShadow" ${checked(settings.forceOpenShadow)}>
        Force open shadow roots
      </label>
      ${catalogBlock}
    </div>`;
}