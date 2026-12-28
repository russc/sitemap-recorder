/**
 * In-memory state of the service worker plus its persistence.
 * (A MV3 service worker can be stopped at any time, so everything important is
 * written to IndexedDB / chrome.storage and reloaded lazily.)
 */
import { getMapRecord, putMapRecord } from '../shared/db';
import { Settings } from '../shared/messages';
import { emptyMap } from '../shared/sitemap';
import { Change, Ctx, PendingClick, SiteMap } from '../shared/types';

export interface TabState {
  origin: string;
  ctx: Ctx | null;
  pending: PendingClick | null;
}

export const NOOP_WAIT_MS = 3000;
export const NAVIGATION_WAIT_MS = 15000;

export const tabStates = new Map<number, TabState>();
export const maps = new Map<string, SiteMap>();
export const feeds = new Map<string, Change[]>();
/** Mutable global settings, loaded from chrome.storage.local at startup. */
export const runtime = {
  /** which origins are currently being recorded */
  recording: {} as Record<string, boolean>,
  settings: { heatmap: true, forceOpenShadow: false, loggedIn: false } as Settings,
};
export const queues = new Map<number, Promise<unknown>>();
export const persistTimers = new Map<string, ReturnType<typeof setTimeout>>();

// ------------------------------------------------------------------ bootstrap / persistence

export const ready = (async () => {
  const [local, session] = await Promise.all([
    chrome.storage.local.get(['recording', 'settings']),
    chrome.storage.session.get(['tabs', 'feeds']),
  ]);
  runtime.recording = (local.recording as Record<string, boolean>) ?? {};
  runtime.settings = { ...runtime.settings, ...((local.settings as Partial<Settings>) ?? {}) };
  for (const [k, v] of Object.entries((session.tabs as Record<string, TabState>) ?? {}))
    tabStates.set(Number(k), v);
  for (const [k, v] of Object.entries((session.feeds as Record<string, Change[]>) ?? {}))
    feeds.set(k, v);
})();

export let tabsTimer: ReturnType<typeof setTimeout> | undefined;
export function persistTabs() {
  clearTimeout(tabsTimer);
  tabsTimer = setTimeout(() => {
    void chrome.storage.session.set({
      tabs: Object.fromEntries(tabStates),
      feeds: Object.fromEntries(feeds),
    });
  }, 300);
}

export async function getMap(origin: string): Promise<SiteMap> {
  let m = maps.get(origin);
  if (!m) {
    m = (await getMapRecord(origin)) ?? emptyMap(origin);
    if (!m.aliases) m.aliases = {};
    maps.set(origin, m);
  }
  return m;
}

export function persistMap(origin: string) {
  clearTimeout(persistTimers.get(origin));
  persistTimers.set(
    origin,
    setTimeout(() => {
      const m = maps.get(origin);
      if (m) void putMapRecord(m);
    }, 250),
  );
}

export function enqueue<T>(tabId: number, fn: () => Promise<T>): Promise<T> {
  const prev = queues.get(tabId) ?? Promise.resolve();
  const next = prev.then(fn, fn);
  queues.set(
    tabId,
    next.catch(() => undefined),
  );
  return next;
}

export function ensureState(tabId: number, origin: string): TabState {
  let st = tabStates.get(tabId);
  if (!st || st.origin !== origin) {
    st = { origin, ctx: null, pending: null };
    tabStates.set(tabId, st);
  }
  return st;
}

export function pushFeed(origin: string, changes: Change[]) {
  if (!changes.length) return;
  const f = feeds.get(origin) ?? [];
  f.unshift(...changes.slice().reverse());
  feeds.set(origin, f.slice(0, 80));
  persistTabs();
}
