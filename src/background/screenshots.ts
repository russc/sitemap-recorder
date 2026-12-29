/**
 * Screenshots: whole-page shots and element crops.
 * Chrome allows about two captures per second, so every capture goes through one queue.
 */
import { deleteShotBlob, putShotBlob } from '../shared/db';
import type { MeasureReply } from '../shared/messages';
import { afterMutation, broadcast, sendToTab } from './messaging';
import { getMap, persistMap, runtime } from './state';

const MIN_GAP_MS = 650;
const PAGE_SHOT_MAX_WIDTH = 1440;
const COMPONENT_SHOT_MAX_WIDTH = 800;

let lastCapture = 0;
let chain: Promise<unknown> = Promise.resolve();

const newShotId = () => `shot-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** Runs `job` after the previous capture and keeps the "pending" counter for the panel. */
function queued<T>(job: () => Promise<T>): Promise<T> {
  runtime.shotsPending++;
  broadcast();
  const run = chain.then(async () => {
    const wait = MIN_GAP_MS - (Date.now() - lastCapture);
    if (wait > 0) await sleep(wait);
    return job();
  });
  chain = run
    .catch(() => undefined)
    .finally(() => {
      runtime.shotsPending--;
      broadcast();
    });
  return run;
}

/** Hides the overlay, captures the visible part of the tab, restores the overlay. */
async function captureRaw(
  tabId: number,
  beforeCapture?: () => Promise<boolean>,
): Promise<string | null> {
  const tab = await chrome.tabs.get(tabId);
  if (!tab.active || !tab.url) return null;
  if (beforeCapture && !(await beforeCapture())) return null;

  await Promise.race([sendToTab(tabId, { type: 'prepareShot' }), sleep(500)]);
  try {
    lastCapture = Date.now();
    const dataUrl = await chrome.tabs.captureVisibleTab(tab.windowId, { format: 'png' });
    const after = await chrome.tabs.get(tabId);
    return after.url === tab.url ? dataUrl : null; // navigated while capturing
  } finally {
    void sendToTab(tabId, { type: 'restoreShot' });
  }
}

async function toBitmap(dataUrl: string) {
  return createImageBitmap(await (await fetch(dataUrl)).blob());
}

async function drawScaled(
  bitmap: ImageBitmap,
  source: { x: number; y: number; w: number; h: number },
  maxWidth: number,
): Promise<Blob> {
  const scale = Math.min(1, maxWidth / source.w);
  const w = Math.max(1, Math.round(source.w * scale));
  const h = Math.max(1, Math.round(source.h * scale));
  const canvas = new OffscreenCanvas(w, h);
  canvas.getContext('2d')!.drawImage(bitmap, source.x, source.y, source.w, source.h, 0, 0, w, h);
  return canvas.convertToBlob({ type: 'image/jpeg', quality: 0.85 });
}

async function store(blob: Blob): Promise<string> {
  const id = newShotId();
  await putShotBlob(id, blob);
  return id;
}

// ------------------------------------------------------------------ pages

/** Captures the visible part of the tab as the page's screenshot. */
export function capturePageShot(tabId: number, origin: string, pageId: string, replace = true) {
  return queued(async () => {
    const dataUrl = await captureRaw(tabId);
    if (!dataUrl) return false;
    const bitmap = await toBitmap(dataUrl);
    const id = await store(
      await drawScaled(
        bitmap,
        { x: 0, y: 0, w: bitmap.width, h: bitmap.height },
        PAGE_SHOT_MAX_WIDTH,
      ),
    );
    const map = await getMap(origin);
    const page = map.pages[pageId];
    if (!page || (page.shot && !replace)) {
      void deleteShotBlob(id);
      return false;
    }
    if (page.shot) void deleteShotBlob(page.shot);
    page.shot = id;
    await afterMutation(origin);
    return true;
  }).catch((e) => {
    console.warn('page shot failed', e);
    return false;
  });
}

// ------------------------------------------------------------------ components

/**
 * Scrolls the element into view (in the page), captures the tab and crops
 * the element out. Elements larger than the viewport are cut off and flagged.
 */
export function captureComponentShot(tabId: number, origin: string, componentId: string) {
  return queued(async () => {
    const component = (await getMap(origin)).components[componentId];
    if (!component) return false;

    let measure: MeasureReply | undefined;
    const dataUrl = await captureRaw(tabId, async () => {
      measure = (await sendToTab(tabId, { type: 'measure', selectors: component.selectors })) as
        MeasureReply | undefined;
      return !!measure;
    });
    if (!dataUrl || !measure) {
      await markStale(origin, componentId, !measure);
      return false;
    }

    const bitmap = await toBitmap(dataUrl);
    const { rect, viewport } = measure as MeasureReply;
    const scale = bitmap.width / viewport.w;
    const left = Math.max(0, rect.x);
    const top = Math.max(0, rect.y);
    const right = Math.min(viewport.w, rect.x + rect.w);
    const bottom = Math.min(viewport.h, rect.y + rect.h);
    if (right - left < 2 || bottom - top < 2) return false;

    const clipped =
      rect.x < 0 || rect.y < 0 || rect.x + rect.w > viewport.w || rect.y + rect.h > viewport.h;
    const id = await store(
      await drawScaled(
        bitmap,
        { x: left * scale, y: top * scale, w: (right - left) * scale, h: (bottom - top) * scale },
        COMPONENT_SHOT_MAX_WIDTH,
      ),
    );

    const map = await getMap(origin);
    const current = map.components[componentId];
    if (!current) {
      void deleteShotBlob(id);
      return false;
    }
    if (current.shot) void deleteShotBlob(current.shot);
    current.shot = id;
    current.clipped = clipped || undefined;
    current.stale = undefined;
    persistMap(origin);
    await afterMutation(origin);
    return true;
  }).catch((e) => {
    console.warn('component shot failed', e);
    return false;
  });
}

async function markStale(origin: string, componentId: string, stale: boolean) {
  if (!stale) return;
  const component = (await getMap(origin)).components[componentId];
  if (!component || component.stale) return;
  component.stale = true;
  await afterMutation(origin);
}
