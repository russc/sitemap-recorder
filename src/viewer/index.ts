/** The canvas: a whiteboard of cards, each a web page and a mobile page, placed freely. */
import {
  GEOMETRY as G,
  PLATFORMS,
  PLATFORM_LABEL,
  Platform,
  boundsOf,
  cardSize,
  navLabel,
  slotHeight,
  slotWidth,
} from '../shared/canvas';
import { MAP_CHANGED } from '../shared/messages';
import { Canvas } from './canvas';
import { ViewerCard, ViewerData, embeddedData, storedData } from './data';
import { el, hostOf } from './dom';
import { cardHash, cardIdFromHash, cardUrl, copyText } from './link';
import { openLightbox } from './lightbox';

interface Context {
  data: ViewerData;
  canvas: Canvas;
  /** cards can be moved (in the extension; an exported file is for looking) */
  editable: boolean;
  /** a card a link asked to show */
  linkedId: string | null;
}

/** Keeps the dragged card above the others. */
let top = 1;

function slotView(ctx: Context, card: ViewerCard, platform: Platform): HTMLElement {
  const version = card[platform];
  const place = version && navLabel(ctx.data.nav, platform, version.place);
  const label = el(
    'div',
    { class: 'slot-label', title: version?.url ?? '' },
    el('strong', {}, PLATFORM_LABEL[platform]),
    version ? el('span', { class: place ? 'place' : '' }, place ?? hostOf(version.url)) : null,
  );
  let body: HTMLElement;
  if (version && version.image) {
    body = el('button', {
      class: 'shot',
      type: 'button',
      'aria-label': `Open the ${PLATFORM_LABEL[platform].toLowerCase()} page of ${card.title}`,
      style: `height: ${slotHeight(card, platform)}px`,
    });
    body.append(el('img', { src: version.image, alt: '', draggable: 'false' }));
    body.addEventListener('click', () => {
      if (ctx.canvas.dragged) return;
      openLightbox(card, platform, version, place);
    });
  } else {
    body = el(
      'div',
      { class: 'empty', style: `height: ${G.emptyHeight}px` },
      el(
        'p',
        {},
        version ? 'Picture missing' : `No ${PLATFORM_LABEL[platform].toLowerCase()} page`,
      ),
    );
  }
  return el(
    'div',
    {
      class: `slot ${platform}${version ? '' : ' is-empty'}`,
      style: `width: ${slotWidth(platform)}px`,
    },
    label,
    body,
  );
}

/** Lets a card be dragged by any part of it that is not a picture's click. */
function makeDraggable(ctx: Context, view: HTMLElement, card: ViewerCard) {
  view.addEventListener('pointerdown', (event) => {
    if (event.button !== 0) return;
    // the card handles the press, so the canvas behind it does not start to pan
    event.stopPropagation();
    const start = { x: event.clientX, y: event.clientY, cardX: card.x, cardY: card.y };
    let moved = false;

    const move = (e: PointerEvent) => {
      const dx = (e.clientX - start.x) / ctx.canvas.view.k;
      const dy = (e.clientY - start.y) / ctx.canvas.view.k;
      if (!moved && Math.hypot(dx, dy) * ctx.canvas.view.k < 4) return;
      if (!moved) {
        moved = true;
        view.classList.add('lifted');
        view.style.zIndex = String(++top);
      }
      card.x = Math.round(start.cardX + dx);
      card.y = Math.round(start.cardY + dy);
      view.style.left = `${card.x}px`;
      view.style.top = `${card.y}px`;
    };
    const end = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', end);
      window.removeEventListener('pointercancel', end);
      view.classList.remove('lifted');
      if (!moved) return;
      // the click that follows a drop must not open a picture
      ctx.canvas.dragged = true;
      setTimeout(() => (ctx.canvas.dragged = false), 0);
      void chrome.runtime.sendMessage({
        type: 'panel:canvasMove',
        id: card.id,
        x: card.x,
        y: card.y,
      });
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', end);
    window.addEventListener('pointercancel', end);
  });
}

function render(ctx: Context, world: HTMLElement) {
  world.replaceChildren();
  for (const card of ctx.data.cards) {
    const { w, h } = cardSize(card);
    const link = el('button', {
      class: 'card-link',
      type: 'button',
      title: 'Copy a link to this card',
      'aria-label': `Copy a link to ${card.title}`,
    });
    link.append(el('span', {}, 'Link'));
    link.addEventListener('pointerdown', (event) => event.stopPropagation());
    link.addEventListener('click', (event) => {
      event.stopPropagation();
      const canvasId = new URLSearchParams(location.search).get('c') ?? '';
      const url = cardUrl(location.href, canvasId, card.id);
      void copyText(url).then((copied) => {
        link.querySelector('span')!.textContent = copied ? 'Copied' : 'Copy failed';
        setTimeout(() => (link.querySelector('span')!.textContent = 'Link'), 1600);
      });
      history.replaceState(null, '', cardHash(card.id));
    });
    const view = el(
      'section',
      {
        class: `card${ctx.editable ? ' movable' : ''}${ctx.linkedId === card.id ? ' linked' : ''}`,
        'data-card': card.id,
        id: `card-${card.id}`,
        style: `left: ${card.x}px; top: ${card.y}px; width: ${w}px; height: ${h}px`,
      },
      el(
        'header',
        { style: `height: ${G.headHeight}px` },
        el('h2', { title: card.title }, card.title),
        link,
      ),
      el('div', { class: 'slots' }, ...PLATFORMS.map((p) => slotView(ctx, card, p))),
    );
    if (ctx.editable) makeDraggable(ctx, view, card);
    world.append(view);
  }
}

async function main() {
  const app = document.getElementById('app')!;
  const embedded = embeddedData();

  const world = el('div', { class: 'world' });
  const stage = el('div', { class: 'stage' }, world);
  const title = el('h1', {}, '');
  const meta = el('span', { class: 'meta' }, '');
  const zoomLabel = el('span', { class: 'zoom', 'aria-live': 'off' }, '100%');
  const canvas = new Canvas(stage, world);
  canvas.onChange = (v) => (zoomLabel.textContent = `${Math.round(v.k * 100)}%`);

  let data: ViewerData = { title: '', nav: { web: [], mobile: [] }, cards: [] };
  const fit = () => canvas.fit(boundsOf(data.cards));
  const button = (label: string, text: string, action: () => void) => {
    const b = el('button', { type: 'button', 'aria-label': label, title: label }, text);
    b.addEventListener('click', action);
    return b;
  };
  const toolbar = el(
    'div',
    { class: 'toolbar' },
    el('div', { class: 'heading' }, title, meta),
    el(
      'div',
      { class: 'controls' },
      button('Zoom out', '−', () => canvas.zoomCentre(1 / 1.25)),
      zoomLabel,
      button('Zoom in', '+', () => canvas.zoomCentre(1.25)),
      button('Fit everything', 'Fit', fit),
      button('Actual size', '100%', () => canvas.reset()),
    ),
  );
  const hint = el('p', { class: 'hint' }, '');
  const empty = el(
    'p',
    { class: 'nothing' },
    'Nothing here yet. In the Page Annotator panel, mark a page and use “Add to canvas”.',
  );
  app.append(stage, toolbar, hint);

  window.addEventListener('keydown', (event) => {
    if (document.querySelector('.lightbox') || event.metaKey || event.ctrlKey || event.altKey)
      return;
    if (event.key === '+' || event.key === '=') canvas.zoomCentre(1.25);
    else if (event.key === '-') canvas.zoomCentre(1 / 1.25);
    else if (event.key === '0') canvas.reset();
    else if (event.key.toLowerCase() === 'f') fit();
  });

  const editable = !embedded;
  hint.textContent =
    (editable ? 'Drag a card to move it · ' : '') +
    'drag the background to pan · scroll to move · Ctrl/⌘ + scroll or pinch to zoom · click a picture to open it';

  let first = true;
  const linkedCard = () => {
    const id = cardIdFromHash(location.hash);
    return id ? (data.cards.find((card) => card.id === id) ?? null) : null;
  };
  const showLinked = () => {
    const card = linkedCard();
    if (!card) return false;
    const { w, h } = cardSize(card);
    canvas.fit({ x: card.x, y: card.y, w, h });
    return true;
  };
  window.addEventListener('hashchange', () => {
    if (!showLinked()) return;
    render({ data, canvas, editable, linkedId: cardIdFromHash(location.hash) }, world);
  });

  const show = (next: ViewerData) => {
    data = next;
    document.title = `${data.title} - Page Annotator`;
    title.textContent = data.title;
    meta.textContent =
      `${data.cards.length} ${data.cards.length === 1 ? 'card' : 'cards'}` +
      (data.exportedAt ? ` · exported ${new Date(data.exportedAt).toLocaleString()}` : '');
    render({ data, canvas, editable, linkedId: cardIdFromHash(location.hash) }, world);
    empty.remove();
    if (!data.cards.length) stage.append(empty);
    if (first) {
      first = false;
      if (!showLinked()) fit();
    }
  };

  if (embedded) return show(embedded);

  // the extension's own page: follow the canvas as it changes
  show(await storedData());
  let timer: number | undefined;
  chrome.runtime?.onMessage.addListener((message) => {
    if (message?.type !== MAP_CHANGED) return;
    clearTimeout(timer);
    timer = window.setTimeout(() => void storedData().then(show), 150);
  });
}

void main();
