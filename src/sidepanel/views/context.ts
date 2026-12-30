import type { PanelState } from '../../shared/messages';
import type { PageDoc } from '../../shared/types';

/** Everything the views need, computed once per render. */
export interface ViewContext {
  state: PanelState;
  doc: PageDoc;
  origin: string;
  tabId: number;
}

/** Returns null when the active tab is not an http(s) page. */
export function createContext(state: PanelState): ViewContext | null {
  const origin = state.tab?.origin;
  if (!origin || !state.doc || !state.tab) return null;
  return { state, doc: state.doc, origin, tabId: state.tab.id };
}
