/**
 * The canvas: a whiteboard of cards. A card is a named pair of pages, one for the web and one
 * for mobile (both optional), and sits wherever it was put. Cards are unrelated to each other:
 * where a page belongs is a separate matter, its place in that platform's navigation (the web
 * and the mobile navigation are different, so each has its own tabs).
 *
 * A page is a snapshot of an annotated page: its picture (stored separately as a blob) and a
 * copy of its marks.
 *
 * Everything here is pure; storage lives in db.ts and the service worker.
 */
import type { NodeJson } from './export';
import type { Result } from './doc';
import type { Rect } from './types';

export type Platform = 'web' | 'mobile';
export const PLATFORMS: Platform[] = ['web', 'mobile'];
export const PLATFORM_LABEL: Record<Platform, string> = { web: 'Web', mobile: 'Mobile' };

// ---------------------------------------------------------------- navigation

/** A secondary navigation item, inside a top-level one. */
export interface NavChild {
  id: string;
  title: string;
}

/** A top-level navigation item (a tab) with its secondary items. */
export interface NavItem {
  id: string;
  title: string;
  children: NavChild[];
}

/** The navigation of each platform. They are not the same, so they are kept apart. */
export type Nav = Record<Platform, NavItem[]>;

/** Where a page sits in its platform's navigation. */
export interface NavPlace {
  itemId: string;
  childId?: string;
}

// ---------------------------------------------------------------- cards

/** One annotated page on a card. */
export interface PageVersion {
  pageKey: string;
  url: string;
  title: string;
  capturedAt: number;
  /** size of the page in CSS pixels */
  width: number;
  height: number;
  /** picture pixels per CSS pixel */
  scale: number;
  /** the marks on the page, as the element tree */
  marks: NodeJson[];
  /** its place in the navigation of its platform */
  place?: NavPlace;
}

export interface Card {
  id: string;
  title: string;
  createdAt: number;
  /** position on the canvas (top-left corner, canvas pixels) */
  x: number;
  y: number;
  web?: PageVersion;
  mobile?: PageVersion;
}

export interface Canvas {
  title: string;
  cards: Record<string, Card>;
  nav: Nav;
  updatedAt: number;
}

export const DEFAULT_CANVAS_TITLE = 'Page canvas';

export const emptyNav = (): Nav => ({ web: [], mobile: [] });

export function emptyCanvas(title = DEFAULT_CANVAS_TITLE, now = Date.now()): Canvas {
  return { title, cards: {}, nav: emptyNav(), updatedAt: now };
}

/** Key of a card's picture in the blob store (scoped to one canvas). */
export const shotKey = (canvasId: string, cardId: string, platform: Platform) =>
  `${canvasId}|${cardId}|${platform}`;

/** Ids for stored canvases (record key in IndexedDB). */
export const LEGACY_CANVAS_ID = 'main';

let counter = 0;
const newId = (prefix: string, now: number) =>
  `${prefix}${now.toString(36)}${(counter++ % 1296).toString(36)}${Math.random().toString(36).slice(2, 5)}`;

export const cardList = (canvas: Canvas) =>
  Object.values(canvas.cards).sort((a, b) => a.createdAt - b.createdAt || a.id.localeCompare(b.id));

export const newCanvasId = (now = Date.now()) =>
  newId('cv', now);

// ---------------------------------------------------------------- card geometry

/** Sizes in canvas pixels. The viewer draws cards with these, and new cards are placed with them. */
export const GEOMETRY = {
  webWidth: 380,
  mobileWidth: 190,
  pad: 14,
  slotGap: 12,
  headHeight: 34,
  labelHeight: 22,
  /** height of the placeholder of a slot without a page */
  emptyHeight: 180,
  /** tall pages are cropped on the card (the full picture opens on click) */
  maxPictureHeight: 1600,
  /** space left between cards when one is placed automatically */
  gap: 40,
};

export const slotWidth = (platform: Platform) =>
  platform === 'web' ? GEOMETRY.webWidth : GEOMETRY.mobileWidth;

/** Height of a slot's picture (or placeholder) on the card. */
export function slotHeight(card: Card, platform: Platform): number {
  const version = card[platform];
  if (!version || !version.width) return GEOMETRY.emptyHeight;
  return Math.min(
    GEOMETRY.maxPictureHeight,
    Math.round((slotWidth(platform) * version.height) / version.width),
  );
}

export function cardSize(card: Card): { w: number; h: number } {
  const g = GEOMETRY;
  const content = Math.max(slotHeight(card, 'web'), slotHeight(card, 'mobile'));
  return {
    w: g.pad * 2 + g.webWidth + g.slotGap + g.mobileWidth,
    h: g.pad + g.headHeight + g.labelHeight + content + g.pad,
  };
}

/** Bounding box of all cards (null when there are none). */
export function boundsOf(cards: Card[]): Rect | null {
  if (!cards.length) return null;
  let x1 = Infinity;
  let y1 = Infinity;
  let x2 = -Infinity;
  let y2 = -Infinity;
  for (const card of cards) {
    const { w, h } = cardSize(card);
    x1 = Math.min(x1, card.x);
    y1 = Math.min(y1, card.y);
    x2 = Math.max(x2, card.x + w);
    y2 = Math.max(y2, card.y + h);
  }
  return { x: x1, y: y1, w: x2 - x1, h: y2 - y1 };
}

const overlaps = (a: Rect, b: Rect) =>
  a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

/** Cards per row when new cards are placed automatically. */
const ROW_CARDS = 3;

/**
 * Where a new card of this size goes: beside the newest card, on a new row when the row is
 * full, and never on top of another card. The user moves it from there.
 */
export function nextPosition(canvas: Canvas, size: { w: number; h: number }) {
  const cards = cardList(canvas);
  const gap = GEOMETRY.gap;
  const rowWidth = ROW_CARDS * (size.w + gap);
  const boxes = cards.map((c) => ({ x: c.x, y: c.y, ...cardSize(c) }));
  const last = cards.at(-1);

  let x = 0;
  let y = 0;
  if (last) {
    const { w } = cardSize(last);
    if (last.x + w + gap + size.w <= rowWidth) {
      x = last.x + w + gap;
      y = last.y;
    } else {
      x = 0;
      y = Math.max(...boxes.map((b) => b.y + b.h)) + gap;
    }
  }
  for (let guard = 0; guard < 1000; guard++) {
    const hit = boxes.find((b) => overlaps(b, { x, y, ...size }));
    if (!hit) break;
    x = hit.x + hit.w + gap;
  }
  return { x: Math.round(x), y: Math.round(y) };
}

// ---------------------------------------------------------------- card operations

export function addCard(
  canvas: Canvas,
  input: { title: string },
  now = Date.now(),
  id = newId('c', now),
): Result<{ card: Card }> {
  const title = input.title.trim();
  if (!title) return { ok: false, error: 'Give the card a name.' };
  const card: Card = { id, title, createdAt: now, x: 0, y: 0 };
  Object.assign(card, nextPosition(canvas, cardSize(card)));
  canvas.cards[id] = card;
  canvas.updatedAt = now;
  return { ok: true, card };
}

export function renameCard(
  canvas: Canvas,
  id: string,
  title: string,
  now = Date.now(),
): Result<{ card: Card }> {
  const card = canvas.cards[id];
  if (!card) return { ok: false, error: 'Unknown card.' };
  const clean = title.trim();
  if (!clean) return { ok: false, error: 'Give the card a name.' };
  card.title = clean;
  canvas.updatedAt = now;
  return { ok: true, card };
}

export function moveCard(canvas: Canvas, id: string, x: number, y: number): boolean {
  const card = canvas.cards[id];
  if (!card || !Number.isFinite(x) || !Number.isFinite(y)) return false;
  card.x = Math.round(x);
  card.y = Math.round(y);
  return true;
}

/** Files a snapshot of a page on the card's web or mobile side (replacing what was there). */
export function setVersion(
  canvas: Canvas,
  id: string,
  platform: Platform,
  version: PageVersion,
  now = Date.now(),
): Result<{ card: Card; replaced?: PageVersion }> {
  const card = canvas.cards[id];
  if (!card) return { ok: false, error: 'Unknown card.' };
  if (!PLATFORMS.includes(platform)) return { ok: false, error: 'Choose web or mobile.' };
  const place = cleanPlace(canvas.nav, platform, version.place);
  const replaced = card[platform];
  card[platform] = { ...version, place };
  canvas.updatedAt = now;
  return { ok: true, card, replaced };
}

export function clearVersion(
  canvas: Canvas,
  id: string,
  platform: Platform,
  now = Date.now(),
): boolean {
  const card = canvas.cards[id];
  if (!card?.[platform]) return false;
  card[platform] = undefined;
  canvas.updatedAt = now;
  return true;
}

/** Changes where a page sits in its platform's navigation (undefined: nowhere). */
export function setPlace(
  canvas: Canvas,
  id: string,
  platform: Platform,
  place: NavPlace | undefined,
  now = Date.now(),
): Result<{ card: Card }> {
  const card = canvas.cards[id];
  const version = card?.[platform];
  if (!card || !version) return { ok: false, error: 'There is no page there.' };
  if (place && !cleanPlace(canvas.nav, platform, place)) {
    return { ok: false, error: 'That place is not in the navigation.' };
  }
  version.place = place && cleanPlace(canvas.nav, platform, place);
  canvas.updatedAt = now;
  return { ok: true, card };
}

export function deleteCard(canvas: Canvas, id: string, now = Date.now()): Card | undefined {
  const card = canvas.cards[id];
  if (!card) return undefined;
  delete canvas.cards[id];
  canvas.updatedAt = now;
  return card;
}

// ---------------------------------------------------------------- navigation operations

export type NavOp =
  /** a top-level item, or a secondary one when `parentId` names a top-level item */
  | { add: { title: string; parentId?: string } }
  | { rename: { id: string; title: string } }
  | { remove: { id: string } }
  /** one step up (-1) or down (1) among its siblings */
  | { move: { id: string; by: -1 | 1 } };

/** A place that exists in the navigation, or undefined. */
export function cleanPlace(
  nav: Nav,
  platform: Platform,
  place: NavPlace | undefined,
): NavPlace | undefined {
  const item = nav[platform].find((i) => i.id === place?.itemId);
  if (!item) return undefined;
  const child = item.children.find((c) => c.id === place?.childId);
  return child ? { itemId: item.id, childId: child.id } : { itemId: item.id };
}

/** "Shop › Deals": where a page sits, in words. */
export function navLabel(nav: Nav, platform: Platform, place: NavPlace | undefined) {
  const clean = cleanPlace(nav, platform, place);
  if (!clean) return undefined;
  const item = nav[platform].find((i) => i.id === clean.itemId)!;
  const child = item.children.find((c) => c.id === clean.childId);
  return child ? `${item.title} › ${child.title}` : item.title;
}

/** The `{ item, child }` titles of a place, for the exported JSON. */
export function navTitles(nav: Nav, platform: Platform, place: NavPlace | undefined) {
  const clean = cleanPlace(nav, platform, place);
  if (!clean) return undefined;
  const item = nav[platform].find((i) => i.id === clean.itemId)!;
  const child = item.children.find((c) => c.id === clean.childId);
  return { item: item.title, ...(child ? { child: child.title } : {}) };
}

export function editNav(
  canvas: Canvas,
  platform: Platform,
  op: NavOp,
  now = Date.now(),
  id = newId('v', now),
): Result<{ id?: string }> {
  if (!PLATFORMS.includes(platform)) return { ok: false, error: 'Choose web or mobile.' };
  const items = canvas.nav[platform];
  const touch = () => (canvas.updatedAt = now);

  if ('add' in op) {
    const title = op.add.title.trim();
    if (!title) return { ok: false, error: 'Give the navigation item a name.' };
    if (op.add.parentId) {
      const parent = items.find((i) => i.id === op.add.parentId);
      if (!parent) return { ok: false, error: 'Unknown navigation item.' };
      parent.children.push({ id, title });
    } else {
      items.push({ id, title, children: [] });
    }
    touch();
    return { ok: true, id };
  }

  // find the item (or the secondary item) the operation is about
  const target = 'rename' in op ? op.rename.id : 'remove' in op ? op.remove.id : op.move.id;
  const top = items.findIndex((i) => i.id === target);
  const parent = top >= 0 ? undefined : items.find((i) => i.children.some((c) => c.id === target));
  if (top < 0 && !parent) return { ok: false, error: 'Unknown navigation item.' };
  const siblings: { id: string; title: string }[] = parent ? parent.children : items;
  const index = siblings.findIndex((s) => s.id === target);

  if ('rename' in op) {
    const title = op.rename.title.trim();
    if (!title) return { ok: false, error: 'Give the navigation item a name.' };
    siblings[index].title = title;
  } else if ('move' in op) {
    const to = index + op.move.by;
    if (to >= 0 && to < siblings.length) {
      [siblings[index], siblings[to]] = [siblings[to], siblings[index]];
    }
  } else {
    siblings.splice(index, 1);
    // pages that sat there keep their top-level item, or lose their place with it
    for (const card of Object.values(canvas.cards)) {
      const place = card[platform]?.place;
      if (!place) continue;
      if (!parent && place.itemId === target) card[platform]!.place = undefined;
      else if (parent && place.childId === target) card[platform]!.place = { itemId: place.itemId };
    }
  }
  touch();
  return { ok: true };
}

// ---------------------------------------------------------------- views

/** What the side panel needs to know about a page (no marks, no picture). */
export interface VersionSummary {
  url: string;
  title: string;
  capturedAt: number;
  place?: NavPlace;
}

export interface CardSummary {
  id: string;
  title: string;
  web?: VersionSummary;
  mobile?: VersionSummary;
}

export interface CanvasListEntry {
  id: string;
  title: string;
  updatedAt: number;
}

export interface CanvasSummary {
  id: string;
  title: string;
  nav: Nav;
  cards: CardSummary[];
}

const summaryOf = (v?: PageVersion): VersionSummary | undefined =>
  v && { url: v.url, title: v.title, capturedAt: v.capturedAt, place: v.place };

export function summarize(canvas: Canvas, id: string): CanvasSummary {
  return {
    id,
    title: canvas.title,
    nav: canvas.nav,
    cards: cardList(canvas).map((c) => ({
      id: c.id,
      title: c.title,
      web: summaryOf(c.web),
      mobile: summaryOf(c.mobile),
    })),
  };
}

// ---------------------------------------------------------------- stored data

/**
 * Brings a stored record up to date. The first version kept a tree of nodes
 * (`nodes`, with `parentId`); its nodes become cards in a row, the tree is dropped.
 */
export function normalizeCanvas(raw: unknown): Canvas {
  const data = (raw ?? {}) as Partial<Canvas> & { nodes?: Record<string, Card> };
  const canvas = emptyCanvas(data.title || DEFAULT_CANVAS_TITLE, data.updatedAt ?? Date.now());
  const nav = data.nav as Partial<Nav> | undefined;
  canvas.nav = { web: nav?.web ?? [], mobile: nav?.mobile ?? [] };

  const stored = Object.values(data.cards ?? data.nodes ?? {}).sort(
    (a, b) => a.createdAt - b.createdAt || a.id.localeCompare(b.id),
  );
  for (const card of stored) {
    const clean: Card = {
      id: card.id,
      title: card.title,
      createdAt: card.createdAt,
      x: card.x ?? 0,
      y: card.y ?? 0,
      web: card.web,
      mobile: card.mobile,
    };
    if (card.x === undefined || card.y === undefined) {
      Object.assign(clean, nextPosition(canvas, cardSize(clean)));
    }
    canvas.cards[clean.id] = clean;
  }
  return canvas;
}
