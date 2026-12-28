/** Service worker entry point: connects Chrome events to the handlers in this folder. */
import { ContentMsg, MAP_CHANGED, PanelMsg } from '../shared/messages';
import { originOf } from '../shared/normalize';
import { ctxNodeId } from '../shared/sitemap';
import { runtime, tabStates, queues, ready, persistTabs, NAVIGATION_WAIT_MS } from './state';
import { sendToTab, pushConfig } from './messaging';
import { ensureComponentHooks } from './main-world';
import { captureNodeShot } from './screenshots';
import { markNavigating } from './pending';
import { handleContent } from './content-handler';
import { handlePanel, activeTab } from './panel-handler';

// ------------------------------------------------------------------ wiring

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (!msg || typeof msg.type !== 'string') return false;
  const run = msg.type.startsWith('panel:')
    ? handlePanel(msg as PanelMsg)
    : msg.type === MAP_CHANGED
      ? null
      : handleContent(msg as ContentMsg, sender);
  if (!run) return false;
  run.then(sendResponse).catch((e) => {
    console.error(e);
    sendResponse({ error: String(e) });
  });
  return true;
});

for (const ev of [
  chrome.webNavigation.onBeforeNavigate,
  chrome.webNavigation.onCommitted,
  chrome.webNavigation.onHistoryStateUpdated,
  chrome.webNavigation.onReferenceFragmentUpdated,
] as chrome.events.Event<(d: { tabId: number; frameId: number; url: string }) => void>[]) {
  ev.addListener((d) => {
    if (d.frameId === 0) void markNavigating(d.tabId, d.url);
  });
}

chrome.webNavigation.onCreatedNavigationTarget.addListener((d) => {
  void (async () => {
    await ready;
    const src = tabStates.get(d.sourceTabId);
    if (!src?.pending) return;
    const target = originOf(d.url);
    if (target && target !== src.origin) {
      await markNavigating(d.sourceTabId, d.url);
      return;
    }
    tabStates.set(d.tabId, {
      origin: src.origin,
      ctx: src.ctx,
      pending: { ...src.pending, navigating: true, deadline: Date.now() + NAVIGATION_WAIT_MS },
    });
    src.pending = null;
    persistTabs();
  })();
});

chrome.tabs.onRemoved.addListener((tabId) => {
  tabStates.delete(tabId);
  queues.delete(tabId);
  persistTabs();
});

chrome.commands.onCommand.addListener((cmd) => {
  void (async () => {
    await ready;
    if (cmd === 'toggle-heatmap') {
      runtime.settings = { ...runtime.settings, heatmap: !runtime.settings.heatmap };
      await chrome.storage.local.set({ settings: runtime.settings });
      await pushConfig();
      chrome.runtime.sendMessage({ type: MAP_CHANGED }).catch(() => undefined);
    } else if (cmd === 'capture-now') {
      const tab = await activeTab();
      if (!tab?.id) return;
      void sendToTab(tab.id, { type: 'rescan' });
      const st = tabStates.get(tab.id);
      if (st?.ctx) await captureNodeShot(tab.id, st.origin, ctxNodeId(st.ctx), true);
    }
  })();
});

void chrome.sidePanel?.setPanelBehavior({ openPanelOnActionClick: true }).catch(() => undefined);
// the main-world hooks must be registered before pages load, so do it on every worker start
void ensureComponentHooks();

chrome.runtime.onInstalled.addListener(() => {
  void chrome.sidePanel?.setPanelBehavior({ openPanelOnActionClick: true }).catch(() => undefined);
});
