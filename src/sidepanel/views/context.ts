import type { PanelState } from '../../shared/messages';
import { buildIndex, ctxNodeId, MapIndex } from '../../shared/sitemap';
import type { MapNode, SiteMap } from '../../shared/types';

/** Everything the views need, computed once per render. */
export interface ViewContext {
  state: PanelState;
  map: SiteMap;
  origin: string;
  index: MapIndex;
  /** the page/overlay currently shown in the active tab, if recording has seen it */
  currentNodeId: string | null;
  currentNode: MapNode | undefined;
}

/** Returns null when the active tab is not a recordable http(s) page. */
export function createContext(state: PanelState): ViewContext | null {
  const origin = state.tab?.origin;
  if (!origin || !state.map) return null;

  const currentNodeId = state.ctx ? ctxNodeId(state.ctx) : null;
  return {
    state,
    map: state.map,
    origin,
    index: buildIndex(state.map),
    currentNodeId,
    currentNode: currentNodeId ? state.map.nodes[currentNodeId] : undefined,
  };
}
