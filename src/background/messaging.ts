/** Talking to tabs and the side panel: sync state, badge and change notifications. */
import { unionExamples } from '../shared/learning';
import { ContentSync, MAP_CHANGED, ToContentMsg } from '../shared/messages';
import { originOf } from '../shared/normalize';
import { componentsOfPage, nameSummaries } from '../shared/sitemap';
import { TabState, getMap, persistMap, runtime, tabStates, workingPage } from './state';

export async function sendToTab(tabId: number, msg: ToContentMsg) {
  try {
    return await chrome.tabs.sendMessage(tabId, msg);
  } catch {
    return undefined;
  }
}

/** Learned examples used for suggestions: this site's, plus the shared ones when sharing is on. */
export async function examplesFor(origin: string) {
  const map = await getMap(origin);
  return runtime.settings.shareLearning
    ? unionExamples(map.learned, runtime.sharedLearned)
    : map.learned;
}

export async function buildSync(state: TabState): Promise<ContentSync> {
  const map = await getMap(state.origin);
  const page = workingPage(map, state);
  const { inspectAny, minConfidence, filters } = runtime.settings;
  const summaries = nameSummaries(map);
  return {
    selecting: state.selecting,
    settings: { inspectAny, minConfidence, filters },
    page: page ? { id: page.id, name: page.name, kind: page.kind } : null,
    components: page
      ? componentsOfPage(map, page.id).map((c) => ({
          id: c.id,
          name: c.name,
          variant: c.variant,
          container: c.container,
          properties: c.properties,
          parentId: c.parentId,
          selectors: c.selectors,
          signature: c.signature,
          stale: c.stale,
        }))
      : [],
    learned: await examplesFor(state.origin),
    names: summaries.map((n) => n.name),
    variants: Object.fromEntries(
      summaries.filter((n) => n.variants.length).map((n) => [n.key, n.variants]),
    ),
    propertyNames: [
      ...new Set(
        Object.values(map.components).flatMap((c) => (c.properties ?? []).map((p) => p.name)),
      ),
    ].sort(),
  };
}

export async function pushSync(tabId: number) {
  const state = tabStates.get(tabId);
  if (!state) return;
  void sendToTab(tabId, { type: 'sync', sync: await buildSync(state) });
  void updateBadge(tabId, state);
}

/** Sync every tab that shows this origin (or all tabs). */
export async function pushSyncAll(origin?: string) {
  for (const [tabId, state] of tabStates) {
    if (!origin || state.origin === origin) await pushSync(tabId);
  }
}

export async function updateBadge(tabId: number, state: TabState) {
  try {
    const map = await getMap(state.origin);
    const page = workingPage(map, state);
    const count = page ? componentsOfPage(map, page.id).length : 0;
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
export function broadcast(origin?: string) {
  chrome.runtime.sendMessage({ type: MAP_CHANGED, origin }).catch(() => undefined);
}

/** Persist, notify the panel and re-sync the tabs of this origin. */
export async function afterMutation(origin: string) {
  persistMap(origin);
  broadcast(origin);
  await pushSyncAll(origin);
}

export const tabOrigin = (url?: string) => (url ? originOf(url) : null);
