/** Composes the views into the panel and (re)hydrates screenshot thumbnails. */
import { getShotBlob } from '../shared/db';
import { esc } from './html';
import { setRenderHook, store } from './store';
import { createContext } from './views/context';
import { currentView } from './views/current';
import { dataView } from './views/data';
import { feedView } from './views/feed';
import { gapsView } from './views/gaps';
import { headerView, summaryView } from './views/header';
import { interruptsView } from './views/interrupts';
import { nodesView } from './views/nodes';
import { rulesView } from './views/rules';

const app = () => document.getElementById('app')!;

const thumbnailUrls = new Map<string, string>();

function toastHtml(): string {
  return store.toastText ? `<div class="toast">${esc(store.toastText)}</div>` : '';
}

const NOT_RECORDABLE = `
  <div class="hint">
    Open an http(s) page in the active tab. Then press <b>Start recording</b> here and click
    through the site.<br><br>
    (Pages on <code>file://</code>, <code>chrome://</code> and the Web Store cannot be recorded.)
  </div>`;

export function render() {
  if (!store.state) {
    app().innerHTML = '<div class="hint">Loading...</div>';
    return;
  }

  const ctx = createContext(store.state);
  if (!ctx) {
    app().innerHTML = NOT_RECORDABLE + toastHtml();
    return;
  }

  // default the node editor to whatever is open in the tab
  const { map } = ctx;
  if (!store.selectedNode || !map.nodes[store.selectedNode]) {
    const firstPage = Object.values(map.nodes).find((n) => n.kind === 'page');
    store.selectedNode = ctx.currentNodeId ?? firstPage?.id ?? null;
  }

  app().innerHTML = [
    headerView(ctx),
    summaryView(ctx),
    currentView(ctx),
    feedView(ctx),
    gapsView(ctx),
    nodesView(ctx),
    interruptsView(ctx),
    rulesView(ctx),
    dataView(),
    toastHtml(),
  ].join('');

  void hydrateThumbnails();
}

/** Screenshots live in IndexedDB as blobs; point the <img data-shot> tags at object URLs. */
async function hydrateThumbnails() {
  for (const img of app().querySelectorAll<HTMLImageElement>('img[data-shot]')) {
    const shotId = img.dataset.shot!;
    let url = thumbnailUrls.get(shotId);
    if (!url) {
      const blob = await getShotBlob(shotId);
      if (!blob) continue;
      url = URL.createObjectURL(blob);
      thumbnailUrls.set(shotId, url);
    }
    img.src = url;
  }
}

setRenderHook(render);
