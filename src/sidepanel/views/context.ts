import type { PanelState } from '../../shared/messages';
import type { PageNode, SiteMap } from '../../shared/types';

/** Everything the views need, computed once per render. */
export interface ViewContext {
  state: PanelState;
  map: SiteMap;
  origin: string;
  tabId: number;
  /** the page this tab's URL belongs to, if it was added to the map */
  page: PageNode | null;
  /** the page or overlay new components are added to */
  working: PageNode | null;
}

/** Returns null when the active tab is not an http(s) page. */
export function createContext(state: PanelState): ViewContext | null {
  const origin = state.tab?.origin;
  if (!origin || !state.map || !state.tab) return null;

  return {
    state,
    map: state.map,
    origin,
    tabId: state.tab.id,
    page: state.page,
    working: state.working,
  };
}
