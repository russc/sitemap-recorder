/** The canvas: loading and saving it, filing pages on it, exporting it. */
import {
  addCanvasMetaEntry,
  deleteCanvasRecord,
  deleteShotsForCanvas,
  deleteShot,
  ensureCanvasMeta,
  getCanvasRecord,
  getShot,
  putCanvasRecord,
  putShot,
  removeCanvasMetaEntry,
  setActiveCanvasId,
  touchCanvasMeta,
} from '../shared/db';
import {
  Canvas,
  PLATFORMS,
  PLATFORM_LABEL,
  addCard,
  cardList,
  clearVersion,
  cleanPlace,
  deleteCard,
  editNav,
  emptyCanvas,
  moveCard,
  navTitles,
  newCanvasId,
  renameCard,
  setPlace,
  setVersion,
  shotKey,
} from '../shared/canvas';
import type { CanvasExportResult, PanelMsg, PanelReply } from '../shared/messages';
import { pageKeyOf } from '../shared/page-key';
import type { ViewerData } from '../viewer/data';
import viewerBundle from 'viewer:bundle';
import viewerCss from '../viewer/viewer.css';
import { capturePage } from './export';
import { broadcast } from './messaging';

let cacheId: string | null = null;
let cache: Canvas | null = null;

const invalidate = () => {
  cache = null;
  cacheId = null;
};

export async function getActiveCanvas(): Promise<{ id: string; canvas: Canvas }> {
  const meta = await ensureCanvasMeta();
  if (cacheId !== meta.activeId || !cache) {
    cacheId = meta.activeId;
    cache = (await getCanvasRecord(meta.activeId)) ?? emptyCanvas();
  }
  return { id: cacheId, canvas: cache };
}

/** @deprecated use getActiveCanvas */
export async function getCanvas(): Promise<Canvas> {
  return (await getActiveCanvas()).canvas;
}

const save = async (id: string, canvas: Canvas) => {
  await putCanvasRecord(id, canvas);
  await touchCanvasMeta(id, canvas.title, canvas.updatedAt);
  cache = canvas;
  cacheId = id;
};

// ---------------------------------------------------------------- switching

export async function selectCanvas(id: string): Promise<PanelReply> {
  await setActiveCanvasId(id);
  invalidate();
  broadcast();
  return { ok: true };
}

export async function createCanvas(title?: string): Promise<PanelReply> {
  const meta = await ensureCanvasMeta();
  const now = Date.now();
  const id = newCanvasId(now);
  const canvas = emptyCanvas(title?.trim() || `Canvas ${meta.list.length + 1}`, now);
  await putCanvasRecord(id, canvas);
  await addCanvasMetaEntry(id, canvas.title, now);
  await setActiveCanvasId(id);
  invalidate();
  broadcast();
  return { ok: true };
}

export async function removeCanvas(id: string): Promise<PanelReply> {
  const meta = await ensureCanvasMeta();
  if (meta.list.length <= 1) return { ok: false, error: 'Keep at least one canvas.' };
  if (!meta.list.some((e) => e.id === id)) return { ok: false, error: 'Unknown canvas.' };
  await deleteShotsForCanvas(id);
  await deleteCanvasRecord(id);
  await removeCanvasMetaEntry(id);
  invalidate();
  broadcast();
  return { ok: true };
}

// ---------------------------------------------------------------- filing pages

type AddMsg = Extract<PanelMsg, { type: 'panel:canvasAdd' }>;

/** Captures the active page with its marks and files it on the chosen card and platform. */
export async function addPageToCanvas(tab: chrome.tabs.Tab, msg: AddMsg): Promise<PanelReply> {
  const { id: canvasId, canvas } = await getActiveCanvas();
  const existing = msg.cardId ? canvas.cards[msg.cardId] : undefined;
  if (msg.cardId && !existing) return { ok: false, error: 'That card no longer exists.' };
  if (!existing && !msg.newCard?.title.trim()) return { ok: false, error: 'Give the card a name.' };
  if (!PLATFORMS.includes(msg.platform)) return { ok: false, error: 'Choose web or mobile.' };
  if (msg.place && !cleanPlace(canvas.nav, msg.platform, msg.place)) {
    return { ok: false, error: 'That place is not in the navigation.' };
  }

  const pageKey = pageKeyOf(tab.url!);
  const current = existing?.[msg.platform];
  if (current && current.pageKey !== pageKey && !msg.replace) {
    return {
      ok: false,
      confirm: `"${existing!.title}" already has a ${PLATFORM_LABEL[msg.platform].toLowerCase()} page (${hostOf(current.url)}). Replace it?`,
    };
  }

  const capture = await capturePage(tab);

  let card;
  if (existing) card = existing;
  else {
    const added = addCard(canvas, msg.newCard!);
    if (!added.ok) return { ok: false, error: added.error };
    card = added.card;
  }
  const result = setVersion(canvas, card.id, msg.platform, {
    pageKey,
    url: tab.url!,
    title: tab.title ?? '',
    capturedAt: Date.now(),
    width: capture.width,
    height: capture.height,
    scale: capture.scale,
    marks: capture.marks,
    place: msg.place ?? current?.place,
  });
  if (!result.ok) return { ok: false, error: result.error };
  await putShot(shotKey(canvasId, card.id, msg.platform), capture.png);
  await save(canvasId, canvas);
  broadcast();
  return { ok: true, cardId: card.id };
}

const hostOf = (url: string) => {
  try {
    return new URL(url).host;
  } catch {
    return url;
  }
};

// ---------------------------------------------------------------- editing

export async function changeCard(
  msg: Extract<PanelMsg, { type: 'panel:canvasCard' }>,
): Promise<PanelReply> {
  const { id: canvasId, canvas } = await getActiveCanvas();
  const { change } = msg;
  if (!canvas.cards[msg.id]) return { ok: false, error: 'Unknown card.' };

  if ('title' in change) {
    const result = renameCard(canvas, msg.id, change.title);
    if (!result.ok) return { ok: false, error: result.error };
  } else if ('place' in change) {
    const { platform, place } = change.place;
    const result = setPlace(canvas, msg.id, platform, place ?? undefined);
    if (!result.ok) return { ok: false, error: result.error };
  } else if ('clearPlatform' in change) {
    if (clearVersion(canvas, msg.id, change.clearPlatform)) {
      await deleteShot(shotKey(canvasId, msg.id, change.clearPlatform));
    }
  } else {
    const removed = deleteCard(canvas, msg.id);
    if (removed) {
      for (const platform of PLATFORMS) await deleteShot(shotKey(canvasId, removed.id, platform));
    }
  }
  await save(canvasId, canvas);
  broadcast();
  return { ok: true };
}

export async function moveCardTo(id: string, x: number, y: number): Promise<PanelReply> {
  const { id: canvasId, canvas } = await getActiveCanvas();
  if (!moveCard(canvas, id, x, y)) return { ok: false, error: 'Unknown card.' };
  await save(canvasId, canvas);
  return { ok: true };
}

export async function editNavigation(
  msg: Extract<PanelMsg, { type: 'panel:nav' }>,
): Promise<PanelReply> {
  const { id: canvasId, canvas } = await getActiveCanvas();
  const result = editNav(canvas, msg.platform, msg.op);
  if (!result.ok) return { ok: false, error: result.error };
  await save(canvasId, canvas);
  broadcast();
  return { ok: true };
}

export async function setCanvasTitle(title: string): Promise<PanelReply> {
  const { id: canvasId, canvas } = await getActiveCanvas();
  canvas.title = title.trim() || emptyCanvas().title;
  canvas.updatedAt = Date.now();
  await save(canvasId, canvas);
  broadcast();
  return { ok: true };
}

/** Removes every card and picture on the active canvas. Its navigation tabs stay. */
export async function clearCanvas(): Promise<PanelReply> {
  const { id: canvasId, canvas } = await getActiveCanvas();
  const nav = canvas.nav;
  const next = { ...emptyCanvas(canvas.title), nav };
  await deleteShotsForCanvas(canvasId);
  cache = next;
  await save(canvasId, next);
  broadcast();
  return { ok: true };
}

// ---------------------------------------------------------------- export

const slug = (s: string) =>
  s
    .replace(/[^a-z0-9]+/gi, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 50)
    .toLowerCase() || 'canvas';

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as string);
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}

const textUrl = (type: string, text: string) =>
  `data:${type};charset=utf-8,${encodeURIComponent(text)}`;

const safeJson = (value: unknown) => JSON.stringify(value).replace(/</g, '\\u003c');

export function buildCanvasHtml(data: ViewerData): string {
  const script = viewerBundle.replace(/<\/script/gi, '<\\/script');
  const title = data.title.replace(/[<&>"]/g, '');
  return (
    `<!doctype html>\n<html lang="en"><head><meta charset="utf-8">` +
    `<meta name="viewport" content="width=device-width, initial-scale=1">` +
    `<title>${title}</title><style>${viewerCss}</style></head><body>` +
    `<div id="app"></div>` +
    `<script id="canvas-data" type="application/json">${safeJson(data)}</script>` +
    `<script>${script}</script></body></html>`
  );
}

export async function exportCanvas(returnData = false): Promise<CanvasExportResult> {
  const { id: canvasId, canvas } = await getActiveCanvas();
  const cards = cardList(canvas);
  if (!cards.some((c) => c.web || c.mobile)) {
    throw new Error('Add at least one page to the canvas first.');
  }

  const now = new Date();
  const stamp = now.toISOString().slice(0, 16).replace('T', '-').replace(':', '');
  const folder = `${slug(canvas.title)}-${stamp}`;

  const images: Record<string, string> = {};
  const viewerCards: ViewerData['cards'] = [];
  const jsonCards: unknown[] = [];
  const pngs: { name: string; url: string }[] = [];

  for (const card of cards) {
    const viewer: ViewerData['cards'][number] = {
      id: card.id,
      title: card.title,
      createdAt: card.createdAt,
      x: card.x,
      y: card.y,
    };
    const json: Record<string, unknown> = { id: card.id, title: card.title, x: card.x, y: card.y };
    for (const platform of PLATFORMS) {
      const version = card[platform];
      if (!version) continue;
      const blob = await getShot(shotKey(canvasId, card.id, platform));
      const file = `images/${card.id}-${platform}.png`;
      const url = blob ? await blobToDataUrl(blob) : '';
      if (blob) {
        images[file] = url;
        pngs.push({ name: `${folder}/${file}`, url });
      }
      viewer[platform] = { ...version, image: url };
      const { pageKey: _pageKey, place, ...rest } = version;
      json[platform] = {
        ...rest,
        nav: navTitles(canvas.nav, platform, place),
        image: blob ? file : undefined,
      };
    }
    viewerCards.push(viewer);
    jsonCards.push(json);
  }

  const exportedAt = now.toISOString();
  const html = buildCanvasHtml({
    title: canvas.title,
    exportedAt,
    nav: canvas.nav,
    cards: viewerCards,
  });
  const navJson = (platform: 'web' | 'mobile') =>
    canvas.nav[platform].map((i) => ({
      title: i.title,
      children: i.children.map((c) => c.title),
    }));
  const json = JSON.stringify(
    {
      title: canvas.title,
      exportedAt,
      nav: { web: navJson('web'), mobile: navJson('mobile') },
      cards: jsonCards,
    },
    null,
    2,
  );

  const files = [`${folder}/index.html`, `${folder}/canvas.json`, ...pngs.map((p) => p.name)];
  if (!returnData) {
    const download = (filename: string, url: string) =>
      chrome.downloads.download({ url, filename, conflictAction: 'uniquify' });
    await download(files[0], textUrl('text/html', html));
    await download(files[1], textUrl('application/json', json));
    for (const png of pngs) await download(png.name, png.url);
  }

  return {
    folder,
    files,
    cards: cards.length,
    data: returnData ? { html, json, images } : undefined,
  };
}

export const openCanvas = (canvasId?: string, cardId?: string) => {
  const params = new URLSearchParams();
  if (canvasId) params.set('c', canvasId);
  const q = params.toString();
  const hash = cardId ? `#card=${encodeURIComponent(cardId)}` : '';
  chrome.tabs.create({
    url: chrome.runtime.getURL('canvas.html') + (q ? `?${q}` : '') + hash,
  });
};