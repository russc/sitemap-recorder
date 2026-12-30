/** Select-mode settings: suggestion strictness, learning, shadow roots. */
import { isOpen } from '../store';
import type { ViewContext } from './context';

export function settingsView({ state }: ViewContext): string {
  const { settings } = state;
  const checked = (on: boolean) => (on ? 'checked' : '');
  return `
    <details data-section="settings" ${isOpen('settings')}>
      <summary>Select mode settings</summary>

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
    </details>`;
}
