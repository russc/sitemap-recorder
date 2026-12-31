/**
 * Content script entry: connects the page to the service worker.
 *
 * It reports the current URL (so the extension knows which page is being
 * annotated) and forwards messages to the select mode.
 */
import { HINT_EVENT } from '../shared/hooks';
import type { ContentMsg, ContentReply, ToContentMsg } from '../shared/messages';
import { SelectMode } from './select-mode';

const flag = window as unknown as Record<string, unknown>;
if (window.top === window && !flag.__sitemapRecorder) {
  flag.__sitemapRecorder = true;
  main();
}

function main() {
  async function send(msg: ContentMsg): Promise<ContentReply | undefined> {
    try {
      return (await chrome.runtime.sendMessage(msg)) as ContentReply | undefined;
    } catch {
      return undefined; // extension reloaded or worker unavailable
    }
  }

  const select = new SelectMode(send);

  // ---------------------------------------------------------------- page identity

  let lastHref = location.href;
  let lastTitle = document.title;

  async function reportPage(type: 'hello' | 'pageChanged') {
    const reply = await send({ type, url: location.href, title: document.title });
    if (reply?.sync) select.applySync(reply.sync);
  }

  // Single page apps change the URL without a page load: poll plus the usual events.
  function checkPage() {
    if (location.href === lastHref && document.title === lastTitle) return;
    lastHref = location.href;
    lastTitle = document.title;
    void reportPage('pageChanged');
  }
  setInterval(checkPage, 400);
  window.addEventListener('popstate', checkPage);
  window.addEventListener('hashchange', checkPage);
  const navigation = (window as unknown as { navigation?: EventTarget }).navigation;
  navigation?.addEventListener('navigatesuccess', () => setTimeout(checkPage, 150));

  // A web component was defined or a shadow root attached (reported by the main-world hooks).
  document.addEventListener(HINT_EVENT, () => select.rescan());

  // ---------------------------------------------------------------- messages from the service worker

  chrome.runtime.onMessage.addListener((msg: ToContentMsg, _sender, sendResponse) => {
    switch (msg.type) {
      case 'sync':
        select.applySync(msg.sync);
        break;
      case 'exportPrepare':
        void select.exportPrepare().then(
          (prep) => sendResponse(prep),
          () => sendResponse(undefined),
        );
        return true;
      case 'exportScroll':
        void select.exportScroll(msg.y).then(
          (y) => sendResponse(y),
          () => sendResponse(undefined),
        );
        return true;
      case 'exportRestore':
        select.exportRestore();
        break;
      case 'rescan':
        select.rescan();
        break;
      case 'suggestion':
        select.actOnSuggestions(msg.action, msg.ids);
        break;
      case 'highlight':
        select.highlight(msg.id, !!msg.scroll);
        break;
    }
    sendResponse(true);
    return false;
  });

  void reportPage('hello');
}
