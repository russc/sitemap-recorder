/** The canvas: add captures to cards and manage the card list. */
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

export function canvasAddView(ctx: ViewContext): string {
  const { canvas } = ctx.state;
  const form = store.addForm;
  const marked = Object.keys(ctx.doc.components).length;
  const target = canvas.cards.find((c) => c.id === form.target);

  const cardOptions = canvas.cards
    .map(
      (c) =>
        `<option value="${esc(c.id)}" ${c.id === target?.id ? 'selected' : ''}>${esc(c.title)} (${c.shots.length} page${c.shots.length === 1 ? '' : 's'})</option>`,
    )
    .join('');

  const newFields = target
    ? ''
    : `<div class="field">
         <label class="muted small" for="add-title">Name of the new card</label>
         <input id="add-title" type="text" data-add-form="title" value="${esc(form.title)}"
                placeholder="${esc(ctx.state.tab?.title || 'Card name')}">
       </div>`;

  return `
    <div class="tabpage">
      <p class="muted small">Capture the current page with its marks and add it to a card. Choose the same card again to place another snapshot <strong>side by side</strong> on that card in the canvas.</p>
      <div class="field">
        <label class="muted small" for="add-card">Card</label>
        <select id="add-card" data-add-form="target">
          <option value="">New card</option>${cardOptions}
        </select>
      </div>
      ${newFields}
      <div class="btns">
        <button class="primary" data-act="canvas-add" ${ctx.state.exporting || !marked ? 'disabled' : ''}
                title="Takes a picture of the whole page with the marks on it and adds it to the card">
          ${ctx.state.exporting ? 'Capturing...' : 'Add to canvas'}
        </button>
      </div>
      ${marked ? '' : '<div class="muted small"><p>Mark something on this page first.</p></div>'}
    </div>`;
}

function shotChips(card: CardSummary): string {
  if (!card.shots.length) {
    return '<div class="chips"><span class="chip off">No pages yet</span></div>';
  }
  return `<div class="chips">${card.shots
    .map(
      (s) =>
        `<span class="chip on" title="${esc(s.url)}">
          ${esc(s.title || hostOf(s.url))}
          <button class="chip-x" data-act="canvas-remove-shot" data-id="${esc(card.id)}" data-shot="${esc(s.id)}"
                  title="Remove this snapshot" aria-label="Remove snapshot">&#10005;</button>
        </span>`,
    )
    .join('')}</div>`;
}

function cardRow(ctx: ViewContext, card: CardSummary): string {
  return `
    <div class="item comp">
      <div class="grow stack">
        <input type="text" data-card-name="${esc(card.id)}" value="${esc(card.title)}" placeholder="Name">
        ${shotChips(card)}
      </div>
      <div class="stack">
        <button class="small" data-act="canvas-link" data-id="${esc(card.id)}" title="Copy a link that opens the canvas on this card">Link</button>
        <button class="small danger" data-act="canvas-delete" data-id="${esc(card.id)}" title="Remove this card">&#10005;</button>
      </div>
    </div>`;
}

export function canvasCardsView(ctx: ViewContext): string {
  const { canvas, exporting } = ctx.state;
  const pictures = canvas.cards.reduce((n, c) => n + c.shots.length, 0);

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