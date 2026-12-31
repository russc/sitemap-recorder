/**
 * The canvas: a whiteboard of cards. Each card holds zero or more page snapshots
 * (captured screenshots with marks). Cards are placed freely and unrelated to each other.
 */
import type { NodeJson } from './export';
import type { Result } from './doc';
import type { Rect } from './types';

// ---------------------------------------------------------------- snapshots and cards

/** One captured page on a card (picture stored separately by shot id). */
export interface PageSnapshot {
  id: string;
  pageKey: string;
  url: string;
  title: string;
  capturedAt: number;
  width: number;
  height: number;
  scale: number;
  marks: NodeJson[];
}

/** @deprecated legacy alias */
export type PageVersion = PageSnapshot;

export interface Card {
  id: string;
  title: string;
  createdAt: number;
  x: number;
  y: number;
  shots: PageSnapshot[];
}

export interface Canvas {
  title: string;
  cards: Record<string, Card>;
  updatedAt: number;
}

export const DEFAULT_CANVAS_TITLE = 'Page canvas';

/** id used before multi-canvas metadata existed */
export const LEGACY_CANVAS_ID = 'main';

export function emptyCanvas(title = DEFAULT_CANVAS_TITLE, now = Date.now()): Canvas {
  return { title, cards: {}, updatedAt: now };
}

/** Key of a snapshot picture in the blob store. */
export const shotKey = (canvasId: string, cardId: string, shotId: string) =>
  `${canvasId}|${cardId}|${shotId}`;

let counter = 0;
const newId = (prefix: string, now: number) =>
  `${prefix}${now.toString(36)}${(counter++ % 1296).toString(36)}${Math.random().toString(36).slice(2, 5)}`;

export const newShotId = (now = Date.now()) => newId('s', now);

export const cardList = (canvas: Canvas) =>
  Object.values(canvas.cards).sort((a, b) => a.createdAt - b.createdAt || a.id.localeCompare(b.id));

export const newCanvasId = (now = Date.now()) => newId('cv', now);

// ---------------------------------------------------------------- card geometry

export const GEOMETRY = {
  contentWidth: 380,
  pad: 14,
  shotGap: 10,
  headHeight: 34,
  labelHeight: 22,
  emptyHeight: 180,
  maxPictureHeight: 1600,
  gap: 40,
};

export function pictureHeight(snapshot: PageSnapshot): number {
  if (!snapshot.width) return GEOMETRY.emptyHeight;
  return Math.min(
    GEOMETRY.maxPictureHeight,
    Math.round((GEOMETRY.contentWidth * snapshot.height) / snapshot.width),
  );
}

export function cardSize(card: Card): { w: number; h: number } {
  const g = GEOMETRY;
  const slotW = g.contentWidth;
  const n = card.shots.length;
  if (!n) {
    return { w: g.pad * 2 + slotW, h: g.pad + g.headHeight + g.emptyHeight + g.pad };
  }
  const w = g.pad * 2 + n * slotW + (n - 1) * g.shotGap;
  let maxPic = 0;
  for (const shot of card.shots) {
    maxPic = Math.max(maxPic, pictureHeight(shot));
  }
  const h = g.pad + g.headHeight + g.labelHeight + maxPic + g.pad;
  return { w, h };
}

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

const ROW_CARDS = 3;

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
  const card: Card = { id, title, createdAt: now, x: 0, y: 0, shots: [] };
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

/** Appends a snapshot to a card (each add is a new shot). */
export function addShot(
  canvas: Canvas,
  cardId: string,
  snapshot: Omit<PageSnapshot, 'id'>,
  now = Date.now(),
  shotId = newShotId(now),
): Result<{ card: Card; shot: PageSnapshot }> {
  const card = canvas.cards[cardId];
  if (!card) return { ok: false, error: 'Unknown card.' };
  const shot: PageSnapshot = { ...snapshot, id: shotId };
  card.shots.push(shot);
  card.shots.sort((a, b) => a.capturedAt - b.capturedAt || a.id.localeCompare(b.id));
  canvas.updatedAt = now;
  return { ok: true, card, shot };
}

export function removeShot(
  canvas: Canvas,
  cardId: string,
  shotId: string,
  now = Date.now(),
): PageSnapshot | undefined {
  const card = canvas.cards[cardId];
  if (!card) return undefined;
  const index = card.shots.findIndex((s) => s.id === shotId);
  if (index < 0) return undefined;
  const [removed] = card.shots.splice(index, 1);
  canvas.updatedAt = now;
  return removed;
}

export function deleteCard(canvas: Canvas, id: string, now = Date.now()): Card | undefined {
  const card = canvas.cards[id];
  if (!card) return undefined;
  delete canvas.cards[id];
  canvas.updatedAt = now;
  return card;
}

// ---------------------------------------------------------------- views

export interface ShotSummary {
  id: string;
  url: string;
  title: string;
  capturedAt: number;
}

export interface CardSummary {
  id: string;
  title: string;
  shots: ShotSummary[];
}

export interface CanvasListEntry {
  id: string;
  title: string;
  updatedAt: number;
}

export interface CanvasSummary {
  id: string;
  title: string;
  cards: CardSummary[];
}

const shotSummary = (s: PageSnapshot): ShotSummary => ({
  id: s.id,
  url: s.url,
  title: s.title,
  capturedAt: s.capturedAt,
});

export function summarize(canvas: Canvas, id: string): CanvasSummary {
  return {
    id,
    title: canvas.title,
    cards: cardList(canvas).map((c) => ({
      id: c.id,
      title: c.title,
      shots: c.shots.map(shotSummary),
    })),
  };
}

// ---------------------------------------------------------------- stored data

type LegacyCard = Partial<Card> & {
  id: string;
  title: string;
  createdAt: number;
  web?: PageSnapshot;
  mobile?: PageSnapshot & { place?: unknown };
};

function legacyShot(
  version: PageSnapshot & { place?: unknown },
  id: string,
): PageSnapshot {
  const { place: _place, ...rest } = version;
  return { ...rest, id: version.id || id };
}

function shotsOf(card: LegacyCard): PageSnapshot[] {
  if (Array.isArray(card.shots) && card.shots.length) {
    return card.shots.map((s) => ({ ...s, id: s.id || newShotId(s.capturedAt) }));
  }
  const out: PageSnapshot[] = [];
  if (card.web) out.push(legacyShot(card.web as PageSnapshot, 'web'));
  if (card.mobile) out.push(legacyShot(card.mobile as PageSnapshot, 'mobile'));
  return out;
}

/** Brings a stored record up to date (tree nodes, web/mobile slots → shots). */
export function normalizeCanvas(raw: unknown): Canvas {
  const data = (raw ?? {}) as Partial<Canvas> & { nodes?: Record<string, LegacyCard> };
  const canvas = emptyCanvas(data.title || DEFAULT_CANVAS_TITLE, data.updatedAt ?? Date.now());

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
      shots: shotsOf(card),
    };
    if (card.x === undefined || card.y === undefined) {
      Object.assign(clean, nextPosition(canvas, cardSize(clean)));
    }
    canvas.cards[clean.id] = clean;
  }
  return canvas;
}