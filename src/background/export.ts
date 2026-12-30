/**
 * Export: captures the whole page in tiles, stitches them, draws the marks on the
 * picture and saves it together with a JSON file.
 *
 * Chrome allows about two captures per second, so tiles are taken with a pause between them.
 */
import { getDoc } from './state';
import { buildExportJson, numberParts } from '../shared/export';
import type { ExportItem, ExportPrep, ExportResult } from '../shared/messages';
import { broadcast, sendToTab } from './messaging';
import { runtime } from './state';
import { componentTitle, type PageDoc } from '../shared/types';

const MIN_GAP_MS = 600;
/** longest picture side in device pixels (the canvas limit is a bit above this) */
const MAX_SIDE = 16000;
/** pages taller than this (CSS pixels) are cut off */
const MAX_PAGE_HEIGHT = 20000;
const LEGEND_WIDTH = 280;

const COLORS = { area: '#2563eb', component: '#16a34a', part: '#7c3aed' } as const;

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

interface LegendGroup {
  title: string;
  lines: { n: number; text: string }[];
}

interface Tag {
  x: number;
  y: number;
  w: number;
  h: number;
}
const hits = (a: Tag, b: Tag) =>
  a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

/**
 * Draws boxes, name tags (areas and components) and numbered badges (parts) on the
 * stitched page, then the legend of the numbered parts on the right. Coordinates are CSS
 * pixels; the context is already scaled.
 */
function drawMarks(
  ctx: OffscreenCanvasRenderingContext2D,
  items: ExportItem[],
  pageWidth: number,
  pageHeight: number,
  legend: LegendGroup[],
  partNumbers: Map<string, number>,
) {
  const placed: Tag[] = [];
  const order: ExportItem['kind'][] = ['area', 'component', 'part'];
  const visible = items.filter((i) => i.rect.y < pageHeight && i.rect.w > 1 && i.rect.h > 1);

  ctx.font = '600 11px system-ui, -apple-system, Segoe UI, sans-serif';
  ctx.textBaseline = 'middle';

  for (const kind of order) {
    for (const item of visible.filter((i) => i.kind === kind)) {
      const { x, y, w, h } = item.rect;
      const color = COLORS[kind];
      ctx.save();
      ctx.fillStyle = color;
      ctx.globalAlpha = kind === 'area' ? 0.06 : 0.09;
      ctx.fillRect(x, y, w, h);
      ctx.restore();
      ctx.strokeStyle = color;
      ctx.lineWidth = 2;
      ctx.setLineDash(kind === 'area' ? [6, 4] : []);
      ctx.strokeRect(x, y, w, h);
      ctx.setLineDash([]);
    }
  }

  // name tags sit on the top-left edge of their box, nudged right if another tag is there
  for (const item of visible.filter((i) => i.kind !== 'part')) {
    const text = componentTitle({ name: item.name, contentArea: item.kind === 'area' });
    const w = Math.min(ctx.measureText(text).width + 12, 320);
    const h = 16;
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
    ctx.fillStyle = COLORS[item.kind as 'area' | 'component'];
    ctx.beginPath();
    ctx.roundRect(tag.x, tag.y, tag.w, tag.h, 3);
    ctx.fill();
    ctx.fillStyle = '#fff';
    ctx.textAlign = 'left';
    ctx.fillText(text, tag.x + 6, tag.y + tag.h / 2 + 0.5, tag.w - 8);
  }

  // numbered badges on the top-left corner of each part
  ctx.textAlign = 'center';
  for (const item of visible.filter((i) => i.kind === 'part')) {
    const n = partNumbers.get(item.id);
    if (!n) continue;
    const text = String(n);
    const d = Math.max(16, ctx.measureText(text).width + 8);
    const badge: Tag = { x: item.rect.x - 2, y: item.rect.y - 2, w: d, h: 16 };
    for (let guard = 0; guard < 20; guard++) {
      const other = placed.find((p) => hits(badge, p));
      if (!other) break;
      badge.x = other.x + other.w + 2;
    }
    placed.push(badge);
    ctx.fillStyle = COLORS.part;
    ctx.beginPath();
    ctx.roundRect(badge.x, badge.y, badge.w, badge.h, 8);
    ctx.fill();
    ctx.fillStyle = '#fff';
    ctx.fillText(text, badge.x + badge.w / 2, badge.y + badge.h / 2 + 0.5);
  }

  // the legend of numbered parts, to the right of the page
  if (!legend.length) return;
  const x0 = pageWidth + 16;
  let y = 20;
  ctx.textAlign = 'left';
  ctx.fillStyle = '#111827';
  ctx.font = '700 13px system-ui, -apple-system, Segoe UI, sans-serif';
  ctx.fillText('Parts', x0, y);
  y += 22;
  for (const group of legend) {
    ctx.font = '600 12px system-ui, -apple-system, Segoe UI, sans-serif';
    ctx.fillStyle = '#065f46';
    ctx.fillText(group.title, x0, y, LEGEND_WIDTH - 32);
    y += 20;
    for (const line of group.lines) {
      ctx.fillStyle = COLORS.part;
      ctx.beginPath();
      ctx.roundRect(x0, y - 8, 22, 16, 8);
      ctx.fill();
      ctx.fillStyle = '#fff';
      ctx.font = '600 11px system-ui, -apple-system, Segoe UI, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(String(line.n), x0 + 11, y + 0.5);
      ctx.textAlign = 'left';
      ctx.fillStyle = '#111827';
      ctx.font = '12px system-ui, -apple-system, Segoe UI, sans-serif';
      ctx.fillText(line.text, x0 + 30, y, LEGEND_WIDTH - 62);
      y += 22;
    }
    y += 8;
  }
}

/** Height in CSS pixels the legend needs. */
const legendHeight = (legend: { lines: unknown[] }[]) =>
  legend.length ? 20 + 22 + legend.reduce((sum, g) => sum + 20 + g.lines.length * 22 + 8, 0) : 0;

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
  const legendGroups = legendOf(doc);
  const hasLegend = legendGroups.length > 0;
  const outWidth = vw + (hasLegend ? LEGEND_WIDTH : 0);
  const outHeight = Math.max(pageHeight, legendHeight(legendGroups));
  const scale = Math.min(dpr, MAX_SIDE / outHeight, MAX_SIDE / outWidth);

  const canvas = new OffscreenCanvas(Math.round(outWidth * scale), Math.round(outHeight * scale));
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = hasLegend ? '#f3f4f6' : '#ffffff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.setTransform(scale, 0, 0, scale, 0, 0);
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, vw, pageHeight);
  for (const { y, bitmap } of tiles) {
    ctx.drawImage(bitmap, 0, y, vw, bitmap.height / dpr);
    bitmap.close();
  }

  const partNumbers = new Map(
    numberParts(doc).map((p) => [`${p.component.id}|${p.property.id}`, p.n]),
  );
  drawMarks(ctx, prep.items, vw, pageHeight, legendGroups, partNumbers);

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

/** The numbered parts grouped by component, for the legend. */
function legendOf(doc: PageDoc): LegendGroup[] {
  const groups = new Map<string, LegendGroup>();
  for (const part of numberParts(doc)) {
    const c = part.component;
    const group = groups.get(c.id) ?? {
      title: c.variant ? `${c.name} (${c.variant})` : c.name,
      lines: [],
    };
    group.lines.push({ n: part.n, text: `${part.property.name} (${part.property.type})` });
    groups.set(c.id, group);
  }
  return [...groups.values()];
}
