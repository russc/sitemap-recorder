/** The canvas: a whiteboard of cards, each holding one or more page snapshots. */
import { GEOMETRY as G, boundsOf, cardSize, pictureHeight } from '../shared/canvas';
import { MAP_CHANGED } from '../shared/messages';
import { Canvas } from './canvas';
import { ViewerCard, ViewerData, ViewerShot, embeddedData, storedData } from './data';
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

function shotView(ctx: Context, card: ViewerCard, shot: ViewerShot): HTMLElement {
  const subtitle = shot.title.trim() || hostOf(shot.url);
  const label = el(
    'div',
    { class: 'shot-label', title: shot.url },
    el('span', {}, subtitle),
  );
  let body: HTMLElement;
  if (shot.image) {
    body = el('button', {
      class: 'shot',
      type: 'button',
      'aria-label': `Open ${subtitle} on ${card.title}`,
      style: `height: ${pictureHeight(shot)}px`,
    });
    body.append(el('img', { src: shot.image, alt: '', draggable: 'false' }));
    body.addEventListener('click', () => {
      if (ctx.canvas.dragged) return;
      openLightbox(card, shot);
    });
  } else {
    body = el(
      'div',
      { class: 'empty', style: `height: ${G.emptyHeight}px` },
      el('p', {}, 'Picture missing'),
    );
  }
  return el(
    'div',
    {
      class: 'shot-block',
      style: `width:${G.contentWidth}px;flex:0 0 ${G.contentWidth}px`,
    },
    label,
    body,
  );
}

/** Lets a card be dragged by any part of it that is not a picture's click. */
function makeDraggable(ctx: Context, view: HTMLElement, card: ViewerCard) {
  view.addEventListener('pointerdown', (event) => {
    if (event.button !== 0) return;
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

function cardForSize(card: ViewerCard) {
  return {
    id: card.id,
    title: card.title,
    createdAt: card.createdAt,
    x: card.x,
    y: card.y,
    shots: card.shots,
  };
}

function render(ctx: Context, world: HTMLElement) {
  world.replaceChildren();
  for (const card of ctx.data.cards) {
    const sized = cardForSize(card);
    const { w, h } = cardSize(sized);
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
    const shotsBody =
      card.shots.length > 0
        ? card.shots.map((s) => shotView(ctx, card, s))
        : [
            el(
              'div',
              { class: 'empty', style: `height: ${G.emptyHeight}px` },
              el('p', {}, 'No pages yet'),
            ),
          ];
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
      el(
        'div',
        {
          class: 'shots',
          style:
            card.shots.length > 0
              ? `display:flex;flex-direction:row;flex-wrap:nowrap;gap:${G.shotGap}px;align-items:flex-start`
              : '',
        },
        ...shotsBody,
      ),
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

  let data: ViewerData = { title: '', cards: [] };
  const fit = () =>
    canvas.fit(
      boundsOf(
        data.cards.map((c) => ({
          id: c.id,
          title: c.title,
          createdAt: c.createdAt,
          x: c.x,
          y: c.y,
          shots: c.shots,
        })),
      ),
    );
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
    const { w, h } = cardSize(cardForSize(card));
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

  show(await storedData());
  let timer: number | undefined;
  chrome.runtime?.onMessage.addListener((message) => {
    if (message?.type !== MAP_CHANGED) return;
    clearTimeout(timer);
    timer = window.setTimeout(() => void storedData().then(show), 150);
  });
}

void main();