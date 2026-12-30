/** The canvas: adding the page to it as a card's web or mobile page, and the list of cards. */
import { Nav, NavPlace, PLATFORMS, PLATFORM_LABEL, Platform, navLabel } from '../../shared/canvas';
import type { CardSummary } from '../../shared/canvas';
import { esc } from '../html';
import { store } from '../store';
import type { ViewContext } from './context';

const hostOf = (url: string) => {
  try {
    return new URL(url).host;
  } catch {
    return url;
  }
};

// ---------------------------------------------------------------- places in the navigation

/** A place as a select value: the item, or `item:child`. */
export const placeValue = (place?: NavPlace) =>
  place ? (place.childId ? `${place.itemId}:${place.childId}` : place.itemId) : '';

export function parsePlace(value: string): NavPlace | undefined {
  if (!value) return undefined;
  const [itemId, childId] = value.split(':');
  return childId ? { itemId, childId } : { itemId };
}

/** The tabs of a platform's navigation as <option>s (secondary items indented). */
function placeOptions(nav: Nav, platform: Platform, selected: string): string {
  return nav[platform]
    .map((item) => {
      const rows = [{ value: item.id, text: item.title }].concat(
        item.children.map((c) => ({
          value: `${item.id}:${c.id}`,
          text: `\u00a0\u00a0› ${c.title}`,
        })),
      );
      return rows
        .map(
          (r) =>
            `<option value="${esc(r.value)}" ${r.value === selected ? 'selected' : ''}>${esc(r.text)}</option>`,
        )
        .join('');
    })
    .join('');
}

// ---------------------------------------------------------------- add this page

export function canvasAddView(ctx: ViewContext): string {
  const { canvas } = ctx.state;
  const form = store.addForm;
  const platform = form.platform;
  const marked = Object.keys(ctx.doc.components).length;
  const target = canvas.cards.find((c) => c.id === form.target);
  const current = target?.[platform];
  const hasNav = canvas.nav[platform].length > 0;
  const label = PLATFORM_LABEL[platform].toLowerCase();

  const platformChoice = PLATFORMS.map(
    (p) => `<label class="row">
      <input type="radio" name="add-platform" data-add-form="platform" value="${p}" ${platform === p ? 'checked' : ''}>
      ${PLATFORM_LABEL[p]}
    </label>`,
  ).join('');

  const cardOptions = canvas.cards
    .map(
      (c) =>
        `<option value="${esc(c.id)}" ${c.id === target?.id ? 'selected' : ''}>${esc(c.title)}${c[platform] ? ' (has a page)' : ''}</option>`,
    )
    .join('');

  const newFields = target
    ? ''
    : `<div class="field">
         <label class="muted small" for="add-title">Name of the new card</label>
         <input id="add-title" type="text" data-add-form="title" value="${esc(form.title)}"
                placeholder="${esc(ctx.state.tab?.title || 'Card name')}">
       </div>`;

  const keep = current?.place ? navLabel(canvas.nav, platform, current.place) : undefined;
  const place = hasNav
    ? `<div class="field">
         <label class="muted small" for="add-place">Place in the ${label} navigation</label>
         <select id="add-place" data-add-form="place">
           <option value="">${keep ? `Keep its place (${esc(keep)})` : 'No place yet'}</option>
           ${placeOptions(canvas.nav, platform, form.place)}
         </select>
       </div>`
    : `<div class="muted small">
         <p>There is no ${label} navigation yet.</p>
         <button class="small" data-act="tab" data-tab="settings">Add its tabs in Settings</button>
       </div>`;

  return `
    <div class="tabpage">
      <div class="field">
        <span class="muted small">Which kind of page is this?</span>
        <div class="btns">${platformChoice}</div>
      </div>
      <div class="field">
        <label class="muted small" for="add-card">Card</label>
        <select id="add-card" data-add-form="target">
          <option value="">New card</option>${cardOptions}
        </select>
      </div>
      ${newFields}
      ${place}
      <div class="btns">
        <button class="primary" data-act="canvas-add" ${ctx.state.exporting || !marked ? 'disabled' : ''}
                title="Takes a picture of the whole page with the marks on it and puts it on the card">
          ${ctx.state.exporting ? 'Capturing...' : 'Add page'}
        </button>
      </div>
      ${marked ? '' : '<div class="muted small"><p>Mark something on this page first.</p></div>'}
    </div>`;
}

// ---------------------------------------------------------------- the cards

function platformRow(ctx: ViewContext, card: CardSummary, platform: Platform): string {
  const { nav } = ctx.state.canvas;
  const version = card[platform];
  const name = PLATFORM_LABEL[platform];
  if (!version) return `<div class="chips"><span class="chip off">${name}: empty</span></div>`;

  const options = nav[platform].length
    ? `<select data-card-place="${esc(card.id)}:${platform}" title="Place in the ${name.toLowerCase()} navigation">
         <option value="">No place</option>${placeOptions(nav, platform, placeValue(version.place))}
       </select>`
    : '';
  return `
    <div class="platform-row">
      <span class="chip on" title="${esc(version.url)}">
        ${name}: ${esc(hostOf(version.url))}
        <button class="chip-x" data-act="canvas-clear-platform" data-id="${esc(card.id)}" data-platform="${platform}"
                title="Remove the ${name.toLowerCase()} page" aria-label="Remove the ${name.toLowerCase()} page">&#10005;</button>
      </span>
      ${options}
    </div>`;
}

function cardRow(ctx: ViewContext, card: CardSummary): string {
  return `
    <div class="item comp">
      <div class="grow stack">
        <input type="text" data-card-name="${esc(card.id)}" value="${esc(card.title)}" placeholder="Name">
        ${PLATFORMS.map((p) => platformRow(ctx, card, p)).join('')}
      </div>
      <div class="stack">
        <button class="small" data-act="canvas-link" data-id="${esc(card.id)}" title="Copy a link that opens the canvas on this card">Link</button>
        <button class="small danger" data-act="canvas-delete" data-id="${esc(card.id)}" title="Remove this card">&#10005;</button>
      </div>
    </div>`;
}

export function canvasCardsView(ctx: ViewContext): string {
  const { canvas, exporting } = ctx.state;
  const pictures = canvas.cards.reduce((n, c) => n + PLATFORMS.filter((p) => c[p]).length, 0);

  const body = canvas.cards.length
    ? `<div class="list">${canvas.cards.map((c) => cardRow(ctx, c)).join('')}</div>`
    : '<div class="hint"><p>No cards yet. Mark a page, then use "Add to canvas".</p></div>';

  const options = ctx.state.canvases
    .map(
      (c) =>
        `<option value="${esc(c.id)}" ${c.id === ctx.state.activeCanvasId ? 'selected' : ''}>${esc(c.title)}</option>`,
    )
    .join('');
  const canDelete = ctx.state.canvases.length > 1;

  return `
    <div class="tabpage">
      <div class="field">
        <label class="muted small" for="canvas-picker">Canvas</label>
        <div class="row-between gap">
          <select id="canvas-picker" class="grow" data-canvas-select>${options}</select>
          <button class="small" data-act="canvas-new" type="button">New</button>
          <button class="small danger" data-act="canvas-drop" type="button" ${canDelete ? '' : 'disabled'}
                  title="Remove this canvas">Delete</button>
        </div>
      </div>
      <div class="field">
        <label class="muted small" for="canvas-name">Canvas title</label>
        <input id="canvas-name" type="text" data-canvas-title value="${esc(canvas.title)}">
      </div>
      ${body}
      <div class="btns">
        <button class="primary" data-act="canvas-export" ${exporting || !pictures ? 'disabled' : ''}
                title="Alt+Shift+S: saves the canvas page, a JSON file and the pictures to a folder in Downloads">
          Export canvas
        </button>
        <button data-act="canvas-open">Open canvas</button>
        <button class="danger" data-act="canvas-clear" ${canvas.cards.length ? '' : 'disabled'}>Clear canvas</button>
      </div>
    </div>`;
}
