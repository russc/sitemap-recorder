/** Talking to tabs and the side panel: config, coverage, badge and change notifications. */
import { ContentConfig, MAP_CHANGED, ToContentMsg } from '../shared/messages';
import { originOf } from '../shared/normalize';
import { contextCoverage } from '../shared/sitemap';
import { Coverage } from '../shared/types';
import { runtime, tabStates, getMap, persistMap } from './state';

export async function configFor(origin: string): Promise<ContentConfig> {
  const map = await getMap(origin);
  return {
    recording: !!runtime.recording[origin],
    heatmap: runtime.settings.heatmap,
    interrupts: Object.values(map.interrupts),
  };
}

export async function sendToTab(tabId: number, msg: ToContentMsg) {
  try {
    return await chrome.tabs.sendMessage(tabId, msg);
  } catch {
    return undefined;
  }
}

export async function pushConfig(origin?: string) {
  const tabs = await chrome.tabs.query({});
  for (const t of tabs) {
    if (!t.id || !t.url) continue;
    const o = originOf(t.url);
    if (!o || (origin && o !== origin)) continue;
    void sendToTab(t.id, { type: 'config', config: await configFor(o) });
    void updateBadge(t.id, o);
  }
}

export async function pushCoverage(origin: string) {
  const map = await getMap(origin);
  for (const [tabId, st] of tabStates) {
    if (st.origin !== origin) continue;
    const coverage = st.ctx ? contextCoverage(map, st.ctx) : null;
    void sendToTab(tabId, { type: 'coverage', coverage });
    void updateBadge(tabId, origin, coverage);
  }
}

export async function updateBadge(tabId: number, origin: string, coverage?: Coverage | null) {
  try {
    if (!runtime.recording[origin]) {
      await chrome.action.setBadgeText({ tabId, text: '' });
      return;
    }
    if (coverage === undefined) {
      const st = tabStates.get(tabId);
      coverage = st?.ctx ? contextCoverage(await getMap(origin), st.ctx) : null;
    }
    const unseen = coverage?.unseen ?? 0;
    await chrome.action.setBadgeText({
      tabId,
      text: coverage ? (unseen ? String(unseen) : '\u2713') : 'REC',
    });
    await chrome.action.setBadgeBackgroundColor({
      tabId,
      color: unseen ? '#dc2626' : coverage ? '#16a34a' : '#2563eb',
    });
  } catch {
    /* tab gone */
  }
}

export function broadcast(origin: string) {
  chrome.runtime.sendMessage({ type: MAP_CHANGED, origin }).catch(() => undefined);
}

export async function afterMutation(origin: string) {
  persistMap(origin);
  broadcast(origin);
  await pushCoverage(origin);
}
