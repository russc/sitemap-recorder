/** Capturing, downscaling and storing screenshots (page states and first-click images). */
import { deleteShotBlob, putShotBlob } from '../shared/db';
import { getMap, persistMap } from './state';
import { sendToTab, afterMutation } from './messaging';

// ------------------------------------------------------------------ screenshots

export let lastCapture = 0;
export let captureChain: Promise<unknown> = Promise.resolve();
export const inflightShots = new Set<string>();

export async function processShot(
  dataUrl: string,
  click?: { point: { x: number; y: number }; viewport: { w: number; h: number } },
) {
  const blob = await (await fetch(dataUrl)).blob();
  const bmp = await createImageBitmap(blob);
  const scale = Math.min(1, 1440 / bmp.width);
  const w = Math.round(bmp.width * scale);
  const h = Math.round(bmp.height * scale);
  const canvas = new OffscreenCanvas(w, h);
  const ctx = canvas.getContext('2d')!;
  ctx.drawImage(bmp, 0, 0, w, h);
  if (click) {
    const k = w / click.viewport.w;
    const x = click.point.x * k;
    const y = click.point.y * k;
    ctx.fillStyle = 'rgba(239,68,68,0.28)';
    ctx.strokeStyle = '#ef4444';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.arc(x, y, 22, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  }
  return canvas.convertToBlob({ type: 'image/jpeg', quality: 0.8 });
}

/** Captures the visible tab (rate limited, heatmap hidden). Returns a stored shot id, or null. */
export function captureTab(
  tabId: number,
  click?: { point: { x: number; y: number }; viewport: { w: number; h: number } },
): Promise<string | null> {
  const job = captureChain.then(async () => {
    const wait = 650 - (Date.now() - lastCapture);
    if (wait > 0) await new Promise((r) => setTimeout(r, wait));
    try {
      const tab = await chrome.tabs.get(tabId);
      if (!tab.active || !tab.url) return null;
      const urlBefore = tab.url;
      await Promise.race([
        sendToTab(tabId, { type: 'prepareShot' }),
        new Promise((r) => setTimeout(r, 500)),
      ]);
      let dataUrl: string;
      try {
        lastCapture = Date.now();
        dataUrl = await chrome.tabs.captureVisibleTab(tab.windowId, {
          format: 'jpeg',
          quality: 85,
        });
      } finally {
        void sendToTab(tabId, { type: 'restoreShot' });
      }
      const after = await chrome.tabs.get(tabId);
      if (after.url !== urlBefore) return null; // navigated while capturing
      const blob = await processShot(dataUrl, click);
      const id = `shot-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
      await putShotBlob(id, blob);
      return id;
    } catch (e) {
      console.warn('capture failed', e);
      return null;
    }
  });
  captureChain = job.catch(() => undefined);
  return job;
}

export async function captureNodeShot(
  tabId: number,
  origin: string,
  nodeId: string,
  replace = false,
) {
  const key = `${origin}|${nodeId}`;
  if (inflightShots.has(key)) return false;
  inflightShots.add(key);
  try {
    const id = await captureTab(tabId);
    if (!id) return false;
    const map = await getMap(origin);
    const node = map.nodes[nodeId];
    if (!node || (node.shot && !replace)) {
      void deleteShotBlob(id);
      return false;
    }
    if (node.shot) void deleteShotBlob(node.shot);
    node.shot = id;
    await afterMutation(origin);
    return true;
  } finally {
    inflightShots.delete(key);
  }
}

export async function captureClickShot(
  tabId: number,
  origin: string,
  elementId: string,
  click: { point: { x: number; y: number }; viewport: { w: number; h: number } },
) {
  const key = `${origin}|click|${elementId}`;
  if (inflightShots.has(key)) return;
  inflightShots.add(key);
  try {
    const id = await captureTab(tabId, click);
    if (!id) return;
    const map = await getMap(origin);
    const el = map.elements[elementId];
    if (!el || el.clickShot) {
      void deleteShotBlob(id);
      return;
    }
    el.clickShot = id;
    persistMap(origin);
  } finally {
    inflightShots.delete(key);
  }
}
