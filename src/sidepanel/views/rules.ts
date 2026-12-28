/** URL normalization rules. Applying them re-keys the whole map and merges duplicates. */
import { isOpen } from '../store';
import { esc } from '../html';
import type { ViewContext } from './context';

export function rulesView({ map }: ViewContext): string {
  const rules = map.rules;
  const checked = (on: boolean) => (on ? 'checked' : '');

  return `
    <details data-section="rules" ${isOpen('rules')}>
      <summary>URL normalization rules</summary>

      <div class="field">
        <label>Route templates (one per line, e.g. <code>/item/:id</code>)</label>
        <textarea data-rule="templates">${esc(rules.templates.join('\n'))}</textarea>
      </div>
      <label class="row">
        <input type="checkbox" data-rule="autoTemplate" ${checked(rules.autoTemplate)}>
        Collapse numeric / uuid / hex path segments to :id
      </label>
      <label class="row">
        <input type="checkbox" data-rule="ignoreQuery" ${checked(rules.ignoreQuery)}>
        Ignore the query string
      </label>
      <div class="field">
        <label>Ignored query params (comma separated)</label>
        <input type="text" data-rule="ignoredParams" value="${esc(rules.ignoredParams.join(', '))}">
      </div>

      <div class="btns"><button class="primary" data-act="rules-apply">Apply to whole map</button></div>
      <div class="muted">
        Merges duplicate nodes retroactively. utm / fbclid / gclid params and plain #anchors are always
        ignored; #/hash-routes are kept.
      </div>
    </details>`;
}
