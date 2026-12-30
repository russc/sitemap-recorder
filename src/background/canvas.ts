/** The canvas: loading and saving it, filing pages on it, exporting it. */
import {
  clearCanvasRecord,
  clearShots,
  deleteShot,
  getCanvasRecord,
  getShot,
  putCanvasRecord,
  putShot,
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

let cache: Canvas | null = null;

export async function getCanvas(): Promise<Canvas> {
  cache ??= (await getCanvasRecord()) ?? emptyCanvas();
  return cache;
}

const save = async (canvas: Canvas) => putCanvasRecord(canvas);

const hostOf = (url: string) => {
  try {
    return new URL(url).host;
  } catch {
    return url;
  }
};

// ---------------------------------------------------------------- filing pages

type AddMsg = Extract<PanelMsg, { type: 'panel:canvasAdd' }>;

/** Captures the active page with its marks and files it on the chosen card and platform. */
export async function addPageToCanvas(tab: chrome.tabs.Tab, msg: AddMsg): Promise<PanelReply> {
  const canvas = await getCanvas();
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
    // adding the page again keeps its place in the navigation unless a new one is chosen
    place: msg.place ?? current?.place,
  });
  if (!result.ok) return { ok: false, error: result.error };
  await putShot(shotKey(card.id, msg.platform), capture.png);
  await save(canvas);
  broadcast();
  return { ok: true, cardId: card.id };
}

// ---------------------------------------------------------------- editing

export async function changeCard(
  msg: Extract<PanelMsg, { type: 'panel:canvasCard' }>,
): Promise<PanelReply> {
  const canvas = await getCanvas();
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
      await deleteShot(shotKey(msg.id, change.clearPlatform));
    }
  } else {
    const removed = deleteCard(canvas, msg.id);
    if (removed) for (const platform of PLATFORMS) await deleteShot(shotKey(removed.id, platform));
  }
  await save(canvas);
  broadcast();
  return { ok: true };
}

/** A card was dropped somewhere else. Nobody else needs to redraw for that, so no broadcast. */
export async function moveCardTo(id: string, x: number, y: number): Promise<PanelReply> {
  const canvas = await getCanvas();
  if (!moveCard(canvas, id, x, y)) return { ok: false, error: 'Unknown card.' };
  await save(canvas);
  return { ok: true };
}

export async function editNavigation(
  msg: Extract<PanelMsg, { type: 'panel:nav' }>,
): Promise<PanelReply> {
  const canvas = await getCanvas();
  const result = editNav(canvas, msg.platform, msg.op);
  if (!result.ok) return { ok: false, error: result.error };
  await save(canvas);
  broadcast();
  return { ok: true };
}

export async function setCanvasTitle(title: string): Promise<PanelReply> {
  const canvas = await getCanvas();
  canvas.title = title.trim() || emptyCanvas().title;
  canvas.updatedAt = Date.now();
  await save(canvas);
  broadcast();
  return { ok: true };
}

/** Removes every card and picture. The navigation stays: it is a setting. */
export async function clearCanvas(): Promise<PanelReply> {
  const canvas = await getCanvas();
  cache = { ...emptyCanvas(), nav: canvas.nav };
  await clearCanvasRecord();
  await clearShots();
  await save(cache);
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

/** `<` is escaped so that data cannot end the script element it sits in. */
const safeJson = (value: unknown) => JSON.stringify(value).replace(/</g, '\\u003c');

/** The canvas as one HTML file: the viewer, its styles and the data, nothing to load. */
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
  const canvas = await getCanvas();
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
      const blob = await getShot(shotKey(card.id, platform));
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

export const openCanvas = (cardId?: string) =>
  chrome.tabs.create({
    url:
      chrome.runtime.getURL('canvas.html') + (cardId ? `#card=${encodeURIComponent(cardId)}` : ''),
  });
