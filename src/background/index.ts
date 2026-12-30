/** Service worker entry point: connects Chrome events to the handlers in this folder. */
import { ContentMsg, MAP_CHANGED, PanelMsg } from '../shared/messages';
import { handleContent } from './content-handler';
import { ensureComponentHooks } from './main-world';
import { pushSync } from './messaging';
import { activeTab, handlePanel } from './panel-handler';
import { exportCanvas } from './canvas';
import { persistTabs, ready, runtime, tabStates } from './state';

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

chrome.tabs.onRemoved.addListener((tabId) => {
  tabStates.delete(tabId);
  persistTabs();
});

chrome.commands.onCommand.addListener((command) => {
  void (async () => {
    await ready;
    if (command === 'export-canvas') {
      if (!runtime.exporting) {
        await exportCanvas().catch((e) => console.warn('canvas export failed', e));
      }
      return;
    }
    const tab = await activeTab();
    const state = tab?.id ? tabStates.get(tab.id) : undefined;
    if (!tab?.id || !state) return;

    if (command === 'toggle-select') {
      state.selecting = !state.selecting;
      persistTabs();
      await pushSync(tab.id);
      chrome.runtime.sendMessage({ type: MAP_CHANGED }).catch(() => undefined);
    }
  })();
});

void chrome.sidePanel?.setPanelBehavior({ openPanelOnActionClick: true }).catch(() => undefined);
// the main-world hooks must be registered before pages load, so do it on every worker start
void ensureComponentHooks();

chrome.runtime.onInstalled.addListener(() => {
  void chrome.sidePanel?.setPanelBehavior({ openPanelOnActionClick: true }).catch(() => undefined);
});
