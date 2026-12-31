/**
 * Page capture: takes the whole page in tiles, stitches them and draws the marks on the
 * picture. The result is filed in the IA (see ia.ts); nothing is downloaded here.
 *
 * Chrome allows about two captures per second, so tiles are taken with a pause between them.
 */
import { getDoc } from './state';
import { buildMarksJson, type NodeJson } from '../shared/export';
import { KINDS, KIND_ORDER } from '../shared/kinds';
import type { ExportItem, ExportPrep, ToContentMsg } from '../shared/messages';
import { broadcast, sendToTab } from './messaging';
import { runtime } from './state';
import { componentTitle, type ElementKind, type PageDoc } from '../shared/types';

const MIN_GAP_MS = 600;
/** longest picture side in device pixels (the canvas limit is a bit above this) */
const MAX_SIDE = 16000;
/** pages taller than this (CSS pixels) are cut off */
const MAX_PAGE_HEIGHT = 20000;
/** guard against hanging content-script prep (Ionic scroll measurement) */
const EXPORT_PREP_TIMEOUT_MS = 90_000;
const EXPORT_SCROLL_TIMEOUT_MS = 45_000;
const MAX_CAPTURE_TILES = 50;

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
let lastCapture = 0;

async function tabMessage<T>(tabId: number, msg: ToContentMsg, timeoutMs: number): Promise<T | undefined> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return (await Promise.race([
      sendToTab(tabId, msg),
      new Promise<undefined>((resolve) => {
        timer = setTimeout(() => resolve(undefined), timeoutMs);
      }),
    ])) as T | undefined;
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}

async function restoreCapturedTab(tabId: number) {
  await tabMessage(tabId, { type: 'exportRestore' }, 5000);
}

async function captureTile(windowId: number): Promise<ImageBitmap> {
  const wait = MIN_GAP_MS - (Date.now() - lastCapture);
  if (wait > 0) await sleep(wait);
  lastCapture = Date.now();
  const dataUrl = await chrome.tabs.captureVisibleTab(windowId, { format: 'png' });
  return createImageBitmap(await (await fetch(dataUrl)).blob());
}

// ------------------------------------------------------------------ drawing

interface Tag {
  x: number;
  y: number;
  w: number;
  h: number;
}
const hits = (a: Tag, b: Tag) =>
  a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

const TAG_HEIGHT = 18;
const ICON_SIZE = 12;

/** The kind's icon as a white outline inside a tag. */
function drawIcon(ctx: OffscreenCanvasRenderingContext2D, kind: ElementKind, x: number, y: number) {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(ICON_SIZE / 24, ICON_SIZE / 24);
  ctx.strokeStyle = '#fff';
  ctx.lineWidth = 2.4;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.setLineDash([]);
  ctx.stroke(new Path2D(KINDS[kind].icon));
  ctx.restore();
}

/**
 * Draws a box for every marked element (colour by kind, content areas dashed) and a tag with
 * the kind's icon and the name on the top-left edge of each. Tags that would overlap another
 * tag are nudged to the right. Coordinates are CSS pixels; the context is already scaled.
 */
function drawMarks(
  ctx: OffscreenCanvasRenderingContext2D,
  items: ExportItem[],
  pageWidth: number,
  pageHeight: number,
) {
  const placed: Tag[] = [];
  // larger things first, so the smaller things inside them stay on top and keep their tag spot
  const visible = KIND_ORDER.flatMap((kind) =>
    items.filter((i) => i.kind === kind && i.rect.y < pageHeight && i.rect.w > 1 && i.rect.h > 1),
  );

  ctx.font = '600 11px system-ui, -apple-system, Segoe UI, sans-serif';
  ctx.textBaseline = 'middle';

  for (const item of visible) {
    const { x, y, w, h } = item.rect;
    const info = KINDS[item.kind];
    ctx.fillStyle = info.tint;
    ctx.fillRect(x, y, w, h);
    ctx.strokeStyle = info.color;
    ctx.lineWidth = 2;
    ctx.setLineDash(item.kind === 'area' ? [6, 4] : []);
    ctx.strokeRect(x, y, w, h);
    ctx.setLineDash([]);
  }

  for (const item of visible) {
    const text = componentTitle(item);
    const w = Math.min(ctx.measureText(text).width + ICON_SIZE + 16, 340);
    const h = TAG_HEIGHT;
    const { x, y } = item.rect;
    const tag: Tag = { x, y: y >= h ? y - h : y, w, h };
    for (let guard = 0; guard < 20; guard++) {
      const other = placed.find((p) => hits(tag, p));
      if (!other) break;
      tag.x = other.x + other.w + 2;
    }
    if (tag.x + tag.w > pageWidth) {
      // out of room along the edge: tuck it inside the box instead
      tag.x = Math.max(0, Math.min(x, pageWidth - tag.w));
      tag.y = y;
      for (let guard = 0; guard < 20 && placed.some((p) => hits(tag, p)); guard++) tag.y += h + 2;
    }
    placed.push(tag);
    ctx.fillStyle = KINDS[item.kind].color;
    ctx.beginPath();
    ctx.roundRect(tag.x, tag.y, tag.w, tag.h, 3);
    ctx.fill();
    drawIcon(ctx, item.kind, tag.x + 5, tag.y + (tag.h - ICON_SIZE) / 2);
    ctx.fillStyle = '#fff';
    ctx.textAlign = 'left';
    ctx.fillText(text, tag.x + ICON_SIZE + 10, tag.y + tag.h / 2 + 0.5, tag.w - ICON_SIZE - 14);
  }
}

// ------------------------------------------------------------------ the capture

/** An annotated picture of the page and a copy of its marks. */
export interface PageCapture {
  png: Blob;
  /** size of the page in CSS pixels */
  width: number;
  height: number;
  /** picture pixels per CSS pixel */
  scale: number;
  marks: NodeJson[];
}

export async function capturePage(tab: chrome.tabs.Tab): Promise<PageCapture> {
  const tabId = tab.id!;
  if (!tab.active) throw new Error('Open the page in the active tab first.');
  const doc = await getDoc(tab.url!, tab.title ?? '');
  if (!Object.keys(doc.components).length) throw new Error('Mark something on the page first.');

  runtime.exporting = true;
  broadcast();
  try {
    const prep = await tabMessage<ExportPrep>(tabId, { type: 'exportPrepare' }, EXPORT_PREP_TIMEOUT_MS);
    if (!prep) {
      throw new Error(
        'Capture timed out or the page stopped responding. Reload the page and try again.',
      );
    }

    try {
      return await stitch(tab, prep, doc);
    } finally {
      await restoreCapturedTab(tabId);
    }
  } catch (error) {
    await restoreCapturedTab(tabId);
    throw error;
  } finally {
    runtime.exporting = false;
    broadcast();
  }
}

async function stitch(tab: chrome.tabs.Tab, prep: ExportPrep, doc: PageDoc): Promise<PageCapture> {
  const tabId = tab.id!;
  const fullVw = prep.viewport.w;
  const clip = prep.clip;
  const vw = clip?.w ?? prep.width;
  const tileH = Math.max(1, clip?.h ?? prep.viewport.h);
  const pageHeight = Math.min(prep.height, MAX_PAGE_HEIGHT);

  const tops: number[] = [];
  for (let y = 0; y < pageHeight; y += tileH)
    tops.push(Math.min(y, Math.max(0, pageHeight - tileH)));
  const unique = [...new Set(tops)];
  if (unique.length > MAX_CAPTURE_TILES) {
    throw new Error(
      `Page is too tall to capture safely (${unique.length} tiles). Mark a shorter view or scroll a smaller section.`,
    );
  }

  const tiles: { y: number; bitmap: ImageBitmap }[] = [];
  for (let i = 0; i < unique.length; i++) {
    const actual = await tabMessage<number>(
      tabId,
      { type: 'exportScroll', y: unique[i] },
      EXPORT_SCROLL_TIMEOUT_MS,
    );
    if (actual === undefined) {
      throw new Error('Capture stalled while scrolling the page. Reload and try again.');
    }
    await sleep(120);
    tiles.push({ y: actual ?? unique[i], bitmap: await captureTile(tab.windowId) });
  }

  const dpr = tiles[0].bitmap.width / fullVw;
  const scale = Math.min(dpr, MAX_SIDE / pageHeight, MAX_SIDE / vw);
  const sx = (clip?.x ?? 0) * dpr;

  const canvas = new OffscreenCanvas(Math.round(vw * scale), Math.round(pageHeight * scale));
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.setTransform(scale, 0, 0, scale, 0, 0);
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, vw, pageHeight);
  for (const { y, bitmap } of tiles) {
    const destH = Math.min(tileH, pageHeight - y);
    const sy = (clip?.y ?? 0) * dpr;
    const sw = vw * dpr;
    const sh = destH * dpr;
    ctx.drawImage(bitmap, sx, sy, sw, sh, 0, y, vw, destH);
    bitmap.close();
  }

  drawMarks(ctx, prep.items, vw, pageHeight);

  return {
    png: await canvas.convertToBlob({ type: 'image/png' }),
    width: vw,
    height: pageHeight,
    scale: Math.round(scale * 1000) / 1000,
    marks: buildMarksJson(doc, prep.items),
  };
}
