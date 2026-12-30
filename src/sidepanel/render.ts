/** Composes the views into the panel. */
import { esc } from './html';
import { PanelTab, setRenderHook, store } from './store';
import { ViewContext, createContext } from './views/context';
import { headerView } from './views/header';
import { canvasAddView, canvasCardsView } from './views/canvas';
import { pageView } from './views/page';
import { settingsView } from './views/settings';

const app = () => document.getElementById('app')!;

function toastHtml(): string {
  return store.toastText ? `<div class="toast"><p>${esc(store.toastText)}</p></div>` : '';
}

const NOT_ANNOTATABLE = `
  <div class="hint">
    <p>Open an http(s) page in the active tab, press <b>Select</b> and click the parts of the page to mark them.</p>
    <p>(Pages on <code>file://</code>, <code>chrome://</code> and the Web Store cannot be used.)</p>
  </div>`;

const TABS: { id: PanelTab; label: (ctx: ViewContext) => string }[] = [
  { id: 'marks', label: (ctx) => `Marks (${Object.keys(ctx.doc.components).length})` },
  { id: 'add', label: () => 'Add to canvas' },
  { id: 'canvas', label: (ctx) => `Canvas (${ctx.state.canvas.cards.length})` },
  { id: 'settings', label: () => 'Settings' },
];

function tabBar(ctx: ViewContext): string {
  const buttons = TABS.map(
    (tab) =>
      `<button role="tab" class="tab ${store.tab === tab.id ? 'on' : ''}" data-act="tab" data-tab="${tab.id}"
               aria-selected="${store.tab === tab.id}">${esc(tab.label(ctx))}</button>`,
  ).join('');
  return `<div class="tabs" role="tablist">${buttons}</div>`;
}

function tabPage(ctx: ViewContext): string {
  switch (store.tab) {
    case 'add':
      return canvasAddView(ctx);
    case 'canvas':
      return canvasCardsView(ctx);
    case 'settings':
      return settingsView(ctx);
    default:
      return pageView(ctx);
  }
}

export function render() {
  if (!store.state) {
    app().innerHTML = '<div class="hint"><p>Loading...</p></div>';
    return;
  }

  const ctx = createContext(store.state);
  if (!ctx) {
    app().innerHTML = NOT_ANNOTATABLE + toastHtml();
    return;
  }

  app().innerHTML = [headerView(ctx), tabBar(ctx), tabPage(ctx), toastHtml()].join('');
}

setRenderHook(render);
