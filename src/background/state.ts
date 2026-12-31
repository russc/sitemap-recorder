/**
 * In-memory state of the service worker plus its persistence.
 * (A MV3 service worker can be stopped at any time, so everything important is
 * written to IndexedDB / chrome.storage and reloaded lazily.)
 */
import { getDocRecord, putDocRecord } from '../shared/db';
import { emptyDoc, normalizeDoc } from '../shared/doc';
import type { ComponentCatalog } from '../shared/catalog';
import { DEFAULT_SETTINGS, Settings, SuggestionItem } from '../shared/messages';
import { pageKeyOf } from '../shared/page-key';
import type { LearnedExample, PageDoc } from '../shared/types';

export interface TabState {
  origin: string;
  url: string;
  title: string;
  /** select mode: elements can be picked on the page */
  selecting: boolean;
  suggestions: SuggestionItem[];
}

export const tabStates = new Map<number, TabState>();
export const docs = new Map<string, PageDoc>();
export const persistTimers = new Map<string, ReturnType<typeof setTimeout>>();

/** Global values, loaded from chrome.storage.local at startup. */
export const runtime = {
  settings: { ...DEFAULT_SETTINGS } as Settings,
  /** learned examples, one list per site */
  learned: {} as Record<string, LearnedExample[]>,
  /** component name / property hints per origin */
  catalogs: {} as Record<string, ComponentCatalog>,
  exporting: false,
};

// ------------------------------------------------------------------ bootstrap / persistence

export const ready = (async () => {
  const [local, session] = await Promise.all([
    chrome.storage.local.get(['settings', 'learned', 'catalogs']),
    chrome.storage.session.get(['tabs']),
  ]);
  const saved = (local.settings as Partial<Settings>) ?? {};
  runtime.settings = {
    forceOpenShadow: saved.forceOpenShadow ?? DEFAULT_SETTINGS.forceOpenShadow,
    minConfidence: saved.minConfidence ?? DEFAULT_SETTINGS.minConfidence,
  };
  runtime.learned = (local.learned as Record<string, LearnedExample[]>) ?? {};
  runtime.catalogs = (local.catalogs as Record<string, ComponentCatalog>) ?? {};
  // data of earlier versions (site maps, design systems) is not used any more
  void chrome.storage.local.remove(['designSystem', 'sharedLearned']);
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
export const saveLearned = () => chrome.storage.local.set({ learned: runtime.learned });
export const saveCatalogs = () => chrome.storage.local.set({ catalogs: runtime.catalogs });

/** The annotations of the page at `url`, loaded from IndexedDB or started empty. */
export async function getDoc(url: string, title = ''): Promise<PageDoc> {
  const key = pageKeyOf(url);
  let doc = docs.get(key);
  if (doc) return doc;
  doc = (await getDocRecord(key)) ?? emptyDoc(url, title);
  doc.components ??= {};
  normalizeDoc(doc);
  docs.set(key, doc);
  return doc;
}

export function persistDoc(key: string) {
  clearTimeout(persistTimers.get(key));
  persistTimers.set(
    key,
    setTimeout(() => {
      const doc = docs.get(key);
      if (doc) void putDocRecord(doc);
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
