/** Settings: the tabs of the web and mobile navigation, and select mode. */
import { PLATFORMS, PLATFORM_LABEL, Platform } from '../../shared/canvas';
import { esc } from '../html';
import type { ViewContext } from './context';

// ---------------------------------------------------------------- navigation

/** A line with an input and a button that adds an item (top level, or inside `parentId`). */
function addRow(platform: Platform, parentId: string, placeholder: string): string {
  return `
    <div class="nav-add">
      <input type="text" data-nav-new="${platform}:${esc(parentId)}" placeholder="${esc(placeholder)}">
      <button class="small" data-act="nav-add" data-platform="${platform}" data-parent="${esc(parentId)}">Add</button>
    </div>`;
}

function itemRow(platform: Platform, id: string, title: string, level: 'top' | 'sub'): string {
  const name = `${platform}:${id}`;
  return `
    <div class="nav-row ${level}">
      <input type="text" data-nav-name="${esc(name)}" value="${esc(title)}" aria-label="Name">
      <button class="small" data-act="nav-move" data-platform="${platform}" data-id="${esc(id)}" data-by="-1" title="Move up" aria-label="Move up">&#8593;</button>
      <button class="small" data-act="nav-move" data-platform="${platform}" data-id="${esc(id)}" data-by="1" title="Move down" aria-label="Move down">&#8595;</button>
      <button class="small danger" data-act="nav-remove" data-platform="${platform}" data-id="${esc(id)}" title="Remove" aria-label="Remove">&#10005;</button>
    </div>`;
}

function platformNav(ctx: ViewContext, platform: Platform): string {
  const items = ctx.state.canvas.nav[platform];
  const label = PLATFORM_LABEL[platform];
  const rows = items
    .map(
      (item) => `
      <div class="nav-item">
        ${itemRow(platform, item.id, item.title, 'top')}
        ${item.children.map((c) => itemRow(platform, c.id, c.title, 'sub')).join('')}
        ${addRow(platform, item.id, `Secondary item in ${item.title}`)}
      </div>`,
    )
    .join('');
  return `
    <div class="panel-box">
      <div class="row-between"><b>${label} navigation</b><span class="muted small">${items.length} tabs</span></div>
      ${rows || `<div class="muted small"><p>No tabs yet.</p></div>`}
      ${addRow(platform, '', `New top-level tab`)}
    </div>`;
}

// ---------------------------------------------------------------- select mode

export function settingsView(ctx: ViewContext): string {
  const { settings } = ctx.state;
  const checked = (on: boolean) => (on ? 'checked' : '');
  return `
    <div class="tabpage">
      <h3>Navigation</h3>
      <p class="muted small">
        The web and the mobile site have different navigation. Add their tabs here, then choose the
        tab each page belongs to when you add it to the canvas.
      </p>
      ${PLATFORMS.map((p) => platformNav(ctx, p)).join('')}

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
    </div>`;
}
