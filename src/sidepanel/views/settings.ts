/** Select-mode settings: what gets outlined, suggestion strictness, learning scope. */
import { isOpen } from '../store';
import type { ViewContext } from './context';

export function settingsView({ state }: ViewContext): string {
  const { settings } = state;
  const checked = (on: boolean) => (on ? 'checked' : '');
  const filter = (key: string, label: string, hint: string) => `
    <label class="row" title="${hint}">
      <input type="checkbox" data-filter="${key}" ${checked(settings.filters[key as keyof typeof settings.filters])}>
      ${label}
    </label>`;

  return `
    <details data-section="settings" ${isOpen('settings')}>
      <summary>Select mode settings</summary>

      <h3>Outline these as candidates</h3>
      ${filter('components', 'Web / Angular / Ionic components', 'Custom elements, Angular hosts, ion-* tags')}
      ${filter('landmarks', 'Landmarks and widgets', 'header, nav, footer, form, table, dialog, ARIA roles')}
      ${filter('repeated', 'Repeated structures', 'Cards and list rows that look alike')}
      ${filter('controls', 'Controls', 'Buttons, inputs and clickable elements')}

      <label class="row">
        <input type="checkbox" data-setting="inspectAny" ${checked(settings.inspectAny)}>
        Inspect any element (pick things that are not outlined)
      </label>

      <div class="field">
        <label>Show suggestions with at least this confidence</label>
        <select data-setting-value="minConfidence">
          <option value="medium" ${settings.minConfidence === 'medium' ? 'selected' : ''}>Medium (more guesses)</option>
          <option value="high" ${settings.minConfidence === 'high' ? 'selected' : ''}>High (only close matches)</option>
        </select>
      </div>

      <label class="row" title="Suggestions on a site also learn from names you gave on other sites">
        <input type="checkbox" data-setting="shareLearning" ${checked(settings.shareLearning)}>
        Share what is learned between sites
      </label>
      <label class="row" title="Patches attachShadow so closed shadow roots can be inspected. Reload pages after changing.">
        <input type="checkbox" data-setting="forceOpenShadow" ${checked(settings.forceOpenShadow)}>
        Force open shadow roots
      </label>
    </details>`;
}
