/**
 * In-memory state of the service worker plus its persistence.
 * (A MV3 service worker can be stopped at any time, so everything important is
 * written to IndexedDB / chrome.storage and reloaded lazily.)
 */
import { getMapRecord, putMapRecord } from '../shared/db';
import { DEFAULT_SETTINGS, Settings, SuggestionItem } from '../shared/messages';
import { isV1Map, migrateV1 } from '../shared/migrate';
import { emptyMap, findPageByUrl } from '../shared/sitemap';
import type { DesignSystemComponent, LearnedExample, PageNode, SiteMap } from '../shared/types';

export interface TabState {
  origin: string;
  url: string;
  title: string;
  /** select mode: components can be picked on the page */
  selecting: boolean;
  /** overlay (or page) components are added to, when it differs from the page of the URL */
  workingPageId?: string;
  suggestions: SuggestionItem[];
}

export const tabStates = new Map<number, TabState>();
export const maps = new Map<string, SiteMap>();
export const persistTimers = new Map<string, ReturnType<typeof setTimeout>>();

/** Global values, loaded from chrome.storage.local at startup. */
export const runtime = {
  settings: { ...DEFAULT_SETTINGS } as Settings,
  designSystem: [] as DesignSystemComponent[],
  /** learned examples shared between sites (only used when settings.shareLearning is on) */
  sharedLearned: [] as LearnedExample[],
  /** screenshots waiting in the capture queue */
  shotsPending: 0,
};

// ------------------------------------------------------------------ bootstrap / persistence

export const ready = (async () => {
  const [local, session] = await Promise.all([
    chrome.storage.local.get(['settings', 'designSystem', 'sharedLearned']),
    chrome.storage.session.get(['tabs']),
  ]);
  const saved = (local.settings as Partial<Settings>) ?? {};
  runtime.settings = {
    ...DEFAULT_SETTINGS,
    ...saved,
    filters: { ...DEFAULT_SETTINGS.filters, ...(saved.filters ?? {}) },
  };
  runtime.designSystem = (local.designSystem as DesignSystemComponent[]) ?? [];
  runtime.sharedLearned = (local.sharedLearned as LearnedExample[]) ?? [];
  for (const [id, state] of Object.entries((session.tabs as Record<string, TabState>) ?? {})) {
    tabStates.set(Number(id), state);
  }
})();

let tabsTimer: ReturnType<typeof setTimeout> | undefined;
export function persistTabs() {
  clearTimeout(tabsTimer);
  tabsTimer = setTimeout(() => {
    void chrome.storage.session.set({ tabs: Object.fromEntries(tabStates) });
  }, 300);
}

export const saveSettings = () => chrome.storage.local.set({ settings: runtime.settings });
export const saveDesignSystem = () =>
  chrome.storage.local.set({ designSystem: runtime.designSystem });
export const saveSharedLearned = () =>
  chrome.storage.local.set({ sharedLearned: runtime.sharedLearned });

/** Loads a map from IndexedDB (upgrading schema 1 maps) or starts an empty one. */
export async function getMap(origin: string): Promise<SiteMap> {
  let map = maps.get(origin);
  if (map) return map;

  const stored = await getMapRecord(origin);
  if (stored && isV1Map(stored)) {
    map = migrateV1(stored);
    void putMapRecord(map);
  } else {
    map = (stored as SiteMap | undefined) ?? emptyMap(origin);
  }
  map.components ??= {};
  map.mappings ??= {};
  map.learned ??= [];
  maps.set(origin, map);
  return map;
}

export function persistMap(origin: string) {
  clearTimeout(persistTimers.get(origin));
  persistTimers.set(
    origin,
    setTimeout(() => {
      const map = maps.get(origin);
      if (map) void putMapRecord(map);
    }, 250),
  );
}

// ------------------------------------------------------------------ tabs

export function ensureTab(tabId: number, origin: string, url: string, title: string): TabState {
  let state = tabStates.get(tabId);
  if (!state || state.origin !== origin) {
    state = { origin, url, title, selecting: false, suggestions: [] };
    tabStates.set(tabId, state);
  } else {
    state.url = url;
    state.title = title;
  }
  return state;
}

/** Overlays that belong to a page. */
export function overlaysOf(map: SiteMap, page: PageNode | undefined): PageNode[] {
  if (!page) return [];
  return Object.values(map.pages)
    .filter(
      (p) =>
        p.kind === 'overlay' && (p.parentId === page.id || p.id.startsWith(`overlay|${page.id}|`)),
    )
    .sort((a, b) => a.order - b.order);
}

/** The page components are added to: the chosen overlay, else the page of the tab's URL. */
export function workingPage(map: SiteMap, state: TabState): PageNode | undefined {
  const page = findPageByUrl(map, state.url);
  const chosen = state.workingPageId ? map.pages[state.workingPageId] : undefined;
  if (
    chosen &&
    page &&
    (chosen.id === page.id || overlaysOf(map, page).some((o) => o.id === chosen.id))
  ) {
    return chosen;
  }
  return page;
}
