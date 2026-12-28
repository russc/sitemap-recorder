/**
 * Shared, mutable viewer state: the exported data, derived indexes, and the
 * current UI options. Every module reads from here; `redraw` is wired up in index.ts.
 */
import { shortestPaths, ViewerData } from '../shared/export';
import { buildIndex, nodeLabel } from '../shared/sitemap';

function loadData(): ViewerData {
  const el = document.getElementById('sitemap-data');
  if (!el?.textContent) throw new Error('Missing #sitemap-data element');
  return JSON.parse(el.textContent) as ViewerData;
}

export const data = loadData();
export const map = data.map;
export const index = buildIndex(map);
export const paths = shortestPaths(map);

export type LayoutKind = 'horizontal' | 'radial';

export const options = {
  layout: 'horizontal' as LayoutKind,
  showOverlays: true,
  showGhosts: true,
  showCrossLinks: true,
  showEdgeLabels: true,
};

/** Tree node ids whose children are currently hidden. */
export const collapsed = new Set<string>();

export const ui = {
  /** id of the selected node (a node id, or "ghost|<route>"), if any */
  selected: null as string | null,
  /** current search text */
  query: '',
};

/** Label for any id that may be a real node or a "ghost|<route>" placeholder. */
export function labelFor(id: string): string {
  const node = map.nodes[id];
  return node ? nodeLabel(node) : id.replace(/^ghost\|/, '');
}

/** Ids of nodes matching the current search, or null when there is no search. */
export function searchMatches(): Set<string> | null {
  const query = ui.query.trim().toLowerCase();
  if (!query) return null;

  const matches = new Set<string>();
  for (const node of Object.values(map.nodes)) {
    const haystack = [nodeLabel(node), node.title, node.url, node.notes ?? ''];
    if (haystack.some((text) => text.toLowerCase().includes(query))) matches.add(node.id);
  }
  for (const element of Object.values(map.elements)) {
    if (`${element.label} ${element.href ?? ''}`.toLowerCase().includes(query)) {
      matches.add(element.nodeId);
    }
  }
  return matches;
}
