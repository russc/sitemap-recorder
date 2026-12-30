/** The IA canvas: one card per node, with a web and a mobile slot, on an infinite canvas. */
import { MAP_CHANGED } from '../shared/messages';
import { SLOTS, SLOT_LABEL, Slot, layoutTree } from '../shared/ia';
import { Canvas } from './canvas';
import { ViewerData, ViewerNode, asIa, embeddedData, storedData } from './data';
import { el, hostOf } from './dom';
import { openLightbox } from './lightbox';

// card geometry in CSS pixels, before zoom
const WEB_W = 380;
const MOBILE_W = 190;
const PAD = 14;
const SLOT_GAP = 12;
const HEAD_H = 34;
const LABEL_H = 22;
const EMPTY_H = 180;
/** tall pages are cropped on the card (the full picture opens on click) */
const MAX_SHOT_H = 1600;
const COL_GAP = 90;
const ROW_GAP = 28;

const slotWidth = (slot: Slot) => (slot === 'web' ? WEB_W : MOBILE_W);

function shotHeight(node: ViewerNode, slot: Slot): number {
  const version = node[slot];
  if (!version || !version.width) return EMPTY_H;
  return Math.min(MAX_SHOT_H, Math.round((slotWidth(slot) * version.height) / version.width));
}

function cardSize(node: ViewerNode) {
  const content = Math.max(shotHeight(node, 'web'), shotHeight(node, 'mobile'));
  return {
    w: PAD * 2 + WEB_W + SLOT_GAP + MOBILE_W,
    h: PAD + HEAD_H + LABEL_H + content + PAD,
  };
}

function slotView(node: ViewerNode, slot: Slot, canvas: Canvas): HTMLElement {
  const version = node[slot];
  const label = el(
    'div',
    { class: 'slot-label' },
    el('strong', {}, SLOT_LABEL[slot]),
    version ? el('span', {}, hostOf(version.url)) : null,
  );
  const height = shotHeight(node, slot);
  let body: HTMLElement;
  if (version && version.image) {
    body = el('button', {
      class: 'shot',
      type: 'button',
      'aria-label': `Open the ${SLOT_LABEL[slot]} version of ${node.title}`,
      style: `height: ${height}px`,
    });
    body.append(el('img', { src: version.image, alt: '', draggable: 'false' }));
    body.addEventListener('click', () => {
      if (canvas.dragged) return;
      openLightbox(node, slot, version);
    });
  } else {
    body = el(
      'div',
      { class: 'empty', style: `height: ${EMPTY_H}px` },
      version ? 'Picture missing' : `No ${SLOT_LABEL[slot].toLowerCase()} version`,
    );
  }
  return el(
    'div',
    { class: `slot ${slot}${version ? '' : ' is-empty'}`, style: `width: ${slotWidth(slot)}px` },
    label,
    body,
  );
}

function render(data: ViewerData, canvas: Canvas, world: HTMLElement) {
  world.replaceChildren();
  const ia = asIa(data);
  const byId = new Map(data.nodes.map((n) => [n.id, n]));
  const layout = layoutTree(ia, {
    sizeOf: (n) => cardSize(byId.get(n.id)!),
    colGap: COL_GAP,
    rowGap: ROW_GAP,
  });

  const NS = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('class', 'edges');
  svg.setAttribute('width', String(layout.width));
  svg.setAttribute('height', String(layout.height));
  for (const edge of layout.edges) {
    const from = layout.positions.get(edge.from)!;
    const to = layout.positions.get(edge.to)!;
    const x1 = from.x + from.w;
    const y1 = from.y + PAD + HEAD_H / 2;
    const x2 = to.x;
    const y2 = to.y + PAD + HEAD_H / 2;
    const mid = (x1 + x2) / 2;
    const path = document.createElementNS(NS, 'path');
    path.setAttribute('d', `M${x1} ${y1} C${mid} ${y1} ${mid} ${y2} ${x2} ${y2}`);
    svg.append(path);
  }
  world.append(svg);

  for (const node of data.nodes) {
    const rect = layout.positions.get(node.id);
    if (!rect) continue;
    const count = SLOTS.filter((s) => node[s]).length;
    world.append(
      el(
        'section',
        {
          class: 'card',
          'data-node': node.id,
          style: `left: ${rect.x}px; top: ${rect.y}px; width: ${rect.w}px; height: ${rect.h}px`,
        },
        el(
          'header',
          { style: `height: ${HEAD_H}px` },
          el('h2', { title: node.title }, node.title),
          el('span', { class: 'count' }, `${count} of 2`),
        ),
        el(
          'div',
          { class: 'slots' },
          slotView(node, 'web', canvas),
          slotView(node, 'mobile', canvas),
        ),
      ),
    );
  }
  return layout;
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

  let size = { width: 0, height: 0 };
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
      button('Fit everything', 'Fit', () => canvas.fit(size.width, size.height)),
      button('Actual size', '100%', () => canvas.reset()),
    ),
  );
  const hint = el(
    'p',
    { class: 'hint' },
    'Drag to pan · scroll to move · Ctrl/⌘ + scroll or pinch to zoom · click a picture to open it',
  );
  const empty = el(
    'p',
    { class: 'nothing' },
    'Nothing here yet. In the Page Annotator panel, mark a page and use “Add this page to the IA”.',
  );
  app.append(stage, toolbar, hint);

  window.addEventListener('keydown', (event) => {
    if (document.querySelector('.lightbox') || event.metaKey || event.ctrlKey || event.altKey)
      return;
    if (event.key === '+' || event.key === '=') canvas.zoomCentre(1.25);
    else if (event.key === '-') canvas.zoomCentre(1 / 1.25);
    else if (event.key === '0') canvas.reset();
    else if (event.key.toLowerCase() === 'f') canvas.fit(size.width, size.height);
  });

  let first = true;
  const show = (data: ViewerData) => {
    document.title = `${data.title} - Page Annotator`;
    title.textContent = data.title;
    meta.textContent =
      `${data.nodes.length} ${data.nodes.length === 1 ? 'node' : 'nodes'}` +
      (data.exportedAt ? ` · exported ${new Date(data.exportedAt).toLocaleString()}` : '');
    const layout = render(data, canvas, world);
    size = { width: layout.width, height: layout.height };
    empty.remove();
    if (!data.nodes.length) stage.append(empty);
    if (first) {
      first = false;
      canvas.fit(size.width, size.height);
    }
  };

  if (embedded) return show(embedded);

  // the extension's own page: follow the IA as it changes
  show(await storedData());
  let timer: number | undefined;
  chrome.runtime?.onMessage.addListener((message) => {
    if (message?.type !== MAP_CHANGED) return;
    clearTimeout(timer);
    timer = window.setTimeout(() => void storedData().then(show), 150);
  });
}

void main();
