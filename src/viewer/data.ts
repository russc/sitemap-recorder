/** What the canvas shows, and where it gets it from. */
import { ensureCanvasMeta, getCanvasRecord, getShot } from '../shared/db';
import { Nav, PLATFORMS, PageVersion, cardList, emptyCanvas, shotKey } from '../shared/canvas';

export interface ViewerCard {
  id: string;
  title: string;
  createdAt: number;
  x: number;
  y: number;
  web?: PageVersion & { image: string };
  mobile?: PageVersion & { image: string };
}

export interface ViewerData {
  title: string;
  exportedAt?: string;
  nav: Nav;
  cards: ViewerCard[];
}

function embeddedData(): ViewerData | null {
  const el = document.getElementById('canvas-data');
  if (!el?.textContent) return null;
  return JSON.parse(el.textContent) as ViewerData;
}

/** Reads `?c=<canvasId>`; falls back to the active canvas from storage. */
async function canvasIdFromUrl(): Promise<string> {
  const param = new URLSearchParams(location.search).get('c');
  if (param) return param;
  const meta = await ensureCanvasMeta();
  return meta.activeId;
}

/** A canvas kept by the extension, with its pictures as blob URLs. */
export async function storedData(): Promise<ViewerData> {
  const canvasId = await canvasIdFromUrl();
  const canvas = (await getCanvasRecord(canvasId)) ?? emptyCanvas();
  const cards: ViewerCard[] = [];
  for (const card of cardList(canvas)) {
    const row: ViewerCard = {
      id: card.id,
      title: card.title,
      createdAt: card.createdAt,
      x: card.x,
      y: card.y,
    };
    for (const platform of PLATFORMS) {
      const version = card[platform];
      if (!version) continue;
      const blob = await getShot(shotKey(canvasId, card.id, platform));
      row[platform] = {
        ...version,
        image: blob ? URL.createObjectURL(blob) : '',
      };
    }
    cards.push(row);
  }
  return { title: canvas.title, nav: canvas.nav, cards };
}

export { embeddedData };