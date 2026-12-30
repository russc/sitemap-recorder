/** Composes the views into the panel. */
import { esc } from './html';
import { setRenderHook, store } from './store';
import { createContext } from './views/context';
import { headerView } from './views/header';
import { iaAddView, iaTreeView } from './views/ia';
import { pageView } from './views/page';
import { settingsView } from './views/settings';

const app = () => document.getElementById('app')!;

function toastHtml(): string {
  return store.toastText ? `<div class="toast">${esc(store.toastText)}</div>` : '';
}

const NOT_ANNOTATABLE = `
  <div class="hint">
    Open an http(s) page in the active tab, press <b>Select</b> and click the parts of the page to mark them.<br><br>
    (Pages on <code>file://</code>, <code>chrome://</code> and the Web Store cannot be used.)
  </div>`;

export function render() {
  if (!store.state) {
    app().innerHTML = '<div class="hint">Loading...</div>';
    return;
  }

  const ctx = createContext(store.state);
  if (!ctx) {
    app().innerHTML = NOT_ANNOTATABLE + toastHtml();
    return;
  }

  app().innerHTML = [
    headerView(ctx),
    pageView(ctx),
    iaAddView(ctx),
    iaTreeView(ctx),
    settingsView(ctx),
    toastHtml(),
  ].join('');
}

setRenderHook(render);
