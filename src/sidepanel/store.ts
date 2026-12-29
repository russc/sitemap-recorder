/**
 * Side panel state and the single channel to the service worker.
 * Views read from `store`; actions mutate it and ask `render` to redraw.
 */
import type { PanelMsg, PanelReply, PanelState } from '../shared/messages';

export type TabName = 'page' | 'structure' | 'components' | 'learned' | 'data';

export const store = {
  /** latest snapshot from the service worker (null until the first reply) */
  state: null as PanelState | null,
  /** which tab of the panel is shown */
  tab: 'page' as TabName,
  /** page shown in the Structure editor */
  selectedPage: null as string | null,
  /** an export is running */
  busy: false,
  /** the user edited the rules form but has not applied it yet; do not overwrite it on refresh */
  rulesDirty: false,
  toastText: '',
  /** which collapsible sections are expanded; survives re-renders */
  openSections: new Set<string>(['suggestions', 'components']),
};

/** Value for the `open` attribute of a <details data-section="..."> element. */
export const isOpen = (section: string) => (store.openSections.has(section) ? 'open' : '');

/** Registered by render.ts to avoid an import cycle. */
let renderHook: () => void = () => {};
export function setRenderHook(fn: () => void) {
  renderHook = fn;
}
export const render = () => renderHook();

// ---------------------------------------------------------------- messaging

/** Send a message to the service worker; errors are shown as a toast instead of thrown. */
export async function call(msg: PanelMsg): Promise<PanelReply> {
  try {
    const reply = (await chrome.runtime.sendMessage(msg)) as PanelReply | undefined;
    if (reply?.error) toast(reply.error);
    return reply ?? {};
  } catch (error) {
    toast(String(error));
    return {};
  }
}

export async function refresh() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  const reply = await call({ type: 'panel:getState', tabId: tab?.id });
  store.state = reply.state ?? null;
  render();
}

// ---------------------------------------------------------------- toast

let toastTimer: ReturnType<typeof setTimeout> | undefined;

export function toast(message: string) {
  store.toastText = message;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    store.toastText = '';
    render();
  }, 4000);
  render();
}

// ---------------------------------------------------------------- debounced refresh

let refreshTimer: ReturnType<typeof setTimeout> | undefined;
/** True when a refresh was skipped because the user is typing; replayed on blur. */
export let refreshPending = false;
export const clearRefreshPending = () => (refreshPending = false);

/**
 * Refresh soon, unless the user is editing a field (a re-render would wipe what they typed).
 * Skipped refreshes are replayed from the `focusout` handler in index.ts.
 */
export function scheduleRefresh(appRoot: HTMLElement) {
  clearTimeout(refreshTimer);
  refreshTimer = setTimeout(() => {
    const active = document.activeElement;
    const editing =
      !!active && appRoot.contains(active) && /^(INPUT|TEXTAREA|SELECT)$/.test(active.tagName);

    if (editing || store.rulesDirty) refreshPending = true;
    else void refresh();
  }, 150);
}
