/** Talking to tabs and the side panel: sync state, badge and change notifications. */
import { componentList } from '../shared/doc';
import { ContentSync, MAP_CHANGED, ToContentMsg } from '../shared/messages';
import { originOf, pageKeyOf } from '../shared/page-key';
import { learnedFor } from './learned';
import { TabState, getDoc, persistDoc, runtime, tabStates } from './state';

export async function sendToTab(tabId: number, msg: ToContentMsg) {
  try {
    return await chrome.tabs.sendMessage(tabId, msg);
  } catch {
    return undefined;
  }
}

export async function buildSync(state: TabState): Promise<ContentSync> {
  const doc = await getDoc(state.url, state.title);
  const { inspectAny, minConfidence, filters } = runtime.settings;
  return {
    selecting: state.selecting,
    settings: { inspectAny, minConfidence, filters },
    page: { key: doc.key, title: state.title || doc.title },
    components: componentList(doc).map((c) => ({
      id: c.id,
      name: c.name,
      variant: c.variant,
      contentArea: c.contentArea,
      properties: c.properties,
      parentId: c.parentId,
      selectors: c.selectors,
      signature: c.signature,
      stale: c.stale,
    })),
    learned: learnedFor(state.origin),
  };
}

export async function pushSync(tabId: number) {
  const state = tabStates.get(tabId);
  if (!state) return;
  void sendToTab(tabId, { type: 'sync', sync: await buildSync(state) });
  void updateBadge(tabId, state);
}

/** Sync every tab that shows this page (or all tabs). */
export async function pushSyncAll(key?: string) {
  for (const [tabId, state] of tabStates) {
    if (!key || pageKeyOf(state.url) === key) await pushSync(tabId);
  }
}

export async function updateBadge(tabId: number, state: TabState) {
  try {
    const doc = await getDoc(state.url, state.title);
    const count = Object.keys(doc.components).length;
    await chrome.action.setBadgeText({
      tabId,
      text: state.selecting ? 'SEL' : count ? String(count) : '',
    });
    await chrome.action.setBadgeBackgroundColor({
      tabId,
      color: state.selecting ? '#2563eb' : '#16a34a',
    });
  } catch {
    /* tab gone */
  }
}

/** Tells the side panel that something changed. */
export function broadcast(key?: string) {
  chrome.runtime.sendMessage({ type: MAP_CHANGED, key }).catch(() => undefined);
}

/** Persist, notify the panel and re-sync the tabs showing this page. */
export async function afterMutation(key: string) {
  persistDoc(key);
  broadcast(key);
  await pushSyncAll(key);
}

export const tabOrigin = (url?: string) => (url ? originOf(url) : null);
