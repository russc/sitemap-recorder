/** What the canvas shows, and where it gets it from. */
import { getCanvasRecord, getShot } from '../shared/db';
import { Nav, PLATFORMS, PageVersion, cardList, emptyCanvas, shotKey } from '../shared/canvas';

/** A page with its picture (a data URL in an exported file, a blob URL in the extension). */
export interface ViewerVersion extends PageVersion {
  image: string;
}

export interface ViewerCard {
  id: string;
  title: string;
  createdAt: number;
  x: number;
  y: number;
  web?: ViewerVersion;
  mobile?: ViewerVersion;
}

export interface ViewerData {
  title: string;
  exportedAt?: string;
  nav: Nav;
  cards: ViewerCard[];
}

/** Data embedded in an exported file, if this is one. */
export function embeddedData(): ViewerData | null {
  const el = document.getElementById('canvas-data');
  return el?.textContent ? (JSON.parse(el.textContent) as ViewerData) : null;
}

let urls: string[] = [];

/** The canvas kept by the extension, with its pictures as blob URLs. */
export async function storedData(): Promise<ViewerData> {
  for (const url of urls) URL.revokeObjectURL(url);
  urls = [];
  const canvas = (await getCanvasRecord()) ?? emptyCanvas();
  const cards: ViewerCard[] = [];
  for (const card of cardList(canvas)) {
    const out: ViewerCard = {
      id: card.id,
      title: card.title,
      createdAt: card.createdAt,
      x: card.x,
      y: card.y,
    };
    for (const platform of PLATFORMS) {
      const version = card[platform];
      if (!version) continue;
      const blob = await getShot(shotKey(card.id, platform));
      const image = blob ? URL.createObjectURL(blob) : '';
      if (image) urls.push(image);
      out[platform] = { ...version, image };
    }
    cards.push(out);
  }
  return { title: canvas.title, nav: canvas.nav, cards };
}
