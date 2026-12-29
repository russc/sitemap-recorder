/** Composes the views into the panel and (re)hydrates screenshot thumbnails. */
import { getShotBlob } from '../shared/db';
import { esc } from './html';
import { setRenderHook, store } from './store';
import { createContext } from './views/context';
import { componentsView } from './views/components';
import { dataView } from './views/data';
import { headerView } from './views/header';
import { learnedView } from './views/learned';
import { pageView } from './views/page';
import { structureView } from './views/structure';

const app = () => document.getElementById('app')!;

const thumbnailUrls = new Map<string, string>();

function toastHtml(): string {
  return store.toastText ? `<div class="toast">${esc(store.toastText)}</div>` : '';
}

const NOT_RECORDABLE = `
  <div class="hint">
    Open an http(s) page in the active tab. Then add it to the map here and pick its components.<br><br>
    (Pages on <code>file://</code>, <code>chrome://</code> and the Web Store cannot be used.)
  </div>`;

const TAB_VIEWS = {
  page: pageView,
  structure: structureView,
  components: componentsView,
  learned: learnedView,
  data: dataView,
};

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

  app().innerHTML = [headerView(ctx), TAB_VIEWS[store.tab](ctx), toastHtml()].join('');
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
