/**
 * Export: captures the whole page in tiles, stitches them, draws the marks on the
 * picture and saves it together with a JSON file.
 *
 * Chrome allows about two captures per second, so tiles are taken with a pause between them.
 */
import { getDoc } from './state';
import { buildExportJson } from '../shared/export';
import { KINDS, KIND_ORDER } from '../shared/kinds';
import type { ExportItem, ExportPrep, ExportResult } from '../shared/messages';
import { broadcast, sendToTab } from './messaging';
import { runtime } from './state';
import { componentTitle, type ElementKind } from '../shared/types';

const MIN_GAP_MS = 600;
/** longest picture side in device pixels (the canvas limit is a bit above this) */
const MAX_SIDE = 16000;
/** pages taller than this (CSS pixels) are cut off */
const MAX_PAGE_HEIGHT = 20000;

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
let lastCapture = 0;

async function captureTile(windowId: number): Promise<ImageBitmap> {
  const wait = MIN_GAP_MS - (Date.now() - lastCapture);
  if (wait > 0) await sleep(wait);
  lastCapture = Date.now();
  const dataUrl = await chrome.tabs.captureVisibleTab(windowId, { format: 'png' });
  return createImageBitmap(await (await fetch(dataUrl)).blob());
}

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as string);
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}

const slug = (s: string) =>
  s
    .replace(/^https?:\/\//, '')
    .replace(/[^a-z0-9]+/gi, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 60)
    .toLowerCase() || 'page';

function baseName(url: string, now: Date) {
  let base = url;
  try {
    const u = new URL(url);
    base = u.host + u.pathname;
  } catch {
    /* keep the raw string */
  }
  const stamp = now.toISOString().slice(0, 16).replace('T', '-').replace(':', '');
  return `${slug(base)}-${stamp}`;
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
    const text = componentTitle({ name: item.name, kind: item.kind });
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

// ------------------------------------------------------------------ the export

export async function exportPage(tab: chrome.tabs.Tab, returnData = false): Promise<ExportResult> {
  const tabId = tab.id!;
  if (!tab.active) throw new Error('Open the page in the active tab to export it.');
  const doc = await getDoc(tab.url!, tab.title ?? '');
  if (!Object.keys(doc.components).length) throw new Error('Mark something on the page first.');

  runtime.exporting = true;
  broadcast();
  try {
    const prep = (await sendToTab(tabId, { type: 'exportPrepare' })) as ExportPrep | undefined;
    if (!prep) throw new Error('The page did not answer. Reload it and try again.');

    try {
      return await capture(tab, prep, returnData);
    } finally {
      await sendToTab(tabId, { type: 'exportRestore' });
    }
  } finally {
    runtime.exporting = false;
    broadcast();
  }
}

async function capture(
  tab: chrome.tabs.Tab,
  prep: ExportPrep,
  returnData: boolean,
): Promise<ExportResult> {
  const tabId = tab.id!;
  const doc = await getDoc(tab.url!, tab.title ?? '');
  const vw = prep.viewport.w;
  const vh = prep.viewport.h;
  const pageHeight = Math.min(prep.height, MAX_PAGE_HEIGHT);

  // one picture per viewport height from the top; the last one lines up with the bottom
  const tops: number[] = [];
  for (let y = 0; y < pageHeight; y += vh) tops.push(Math.min(y, Math.max(0, pageHeight - vh)));
  const unique = [...new Set(tops)];

  const tiles: { y: number; bitmap: ImageBitmap }[] = [];
  for (let i = 0; i < unique.length; i++) {
    const actual = (await sendToTab(tabId, {
      type: 'exportScroll',
      y: unique[i],
      hideFixed: i > 0,
    })) as number | undefined;
    tiles.push({ y: actual ?? unique[i], bitmap: await captureTile(tab.windowId) });
  }

  const dpr = tiles[0].bitmap.width / vw;
  const scale = Math.min(dpr, MAX_SIDE / pageHeight, MAX_SIDE / vw);

  const canvas = new OffscreenCanvas(Math.round(vw * scale), Math.round(pageHeight * scale));
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.setTransform(scale, 0, 0, scale, 0, 0);
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, vw, pageHeight);
  for (const { y, bitmap } of tiles) {
    ctx.drawImage(bitmap, 0, y, vw, bitmap.height / dpr);
    bitmap.close();
  }

  drawMarks(ctx, prep.items, vw, pageHeight);

  const png = await canvas.convertToBlob({ type: 'image/png' });
  const now = new Date();
  const base = baseName(doc.url, now);
  const pngName = `${base}.png`;
  const jsonName = `${base}.json`;
  const json = JSON.stringify(
    buildExportJson(doc, prep.items, {
      exportedAt: now.toISOString(),
      screenshot: pngName,
      width: vw,
      height: pageHeight,
      scale: Math.round(scale * 1000) / 1000,
    }),
    null,
    2,
  );

  const pngUrl = await blobToDataUrl(png);
  const jsonUrl = `data:application/json;charset=utf-8,${encodeURIComponent(json)}`;
  if (!returnData) {
    await chrome.downloads.download({ url: pngUrl, filename: pngName, conflictAction: 'uniquify' });
    await chrome.downloads.download({
      url: jsonUrl,
      filename: jsonName,
      conflictAction: 'uniquify',
    });
  }

  return {
    png: pngName,
    json: jsonName,
    width: canvas.width,
    height: canvas.height,
    scale,
    data: returnData ? { png: pngUrl, json: jsonUrl } : undefined,
  };
}
