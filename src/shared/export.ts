import {
  buildIndex,
  elementStatus,
  nodeCoverage,
  nodeLabel,
  siteCoverage,
  unvisitedTargets,
} from './sitemap';
import { SCHEMA_VERSION, SHADOW_SEP, Selector, SiteMap } from './types';

export interface PathStep {
  from: string;
  elementId: string;
  label: string;
  selectors: Selector[];
  to: string;
  outcome: string;
}

/** Shortest click path from the root to every reachable node (breadth first over recorded edges). */
export function shortestPaths(map: SiteMap): Record<string, PathStep[]> {
  const out: Record<string, PathStep[]> = {};
  const root =
    map.rootId && map.nodes[map.rootId]
      ? map.rootId
      : Object.values(map.nodes).find((n) => n.kind === 'page')?.id;
  if (!root) return out;
  const adj = new Map<string, PathStep[]>();
  for (const e of Object.values(map.edges).sort((a, b) => a.firstSeen - b.firstSeen)) {
    if (e.outcome === 'closesOverlay' || e.from === e.to) continue;
    const el = map.elements[e.elementId];
    const step: PathStep = {
      from: e.from,
      elementId: e.elementId,
      label: el?.label ?? '',
      selectors: el?.selectors ?? [],
      to: e.to,
      outcome: e.outcome,
    };
    const l = adj.get(e.from);
    if (l) l.push(step);
    else adj.set(e.from, [step]);
  }
  out[root] = [];
  const q = [root];
  while (q.length) {
    const cur = q.shift()!;
    for (const s of adj.get(cur) ?? []) {
      if (out[s.to]) continue;
      out[s.to] = [...out[cur], s];
      q.push(s.to);
    }
  }
  return out;
}

/**
 * The automation-friendly export. It is a superset of the internal SiteMap (so it can be re-imported
 * to merge into an existing map) with derived data that scripts need: coverage per node, the shortest
 * click path from the root, and the list of links whose targets were never visited.
 */
export function buildExportJson(
  map: SiteMap,
  screenshotFiles: Record<string, string> = {},
  clickFiles: Record<string, string> = {},
) {
  const idx = buildIndex(map);
  const paths = shortestPaths(map);
  const nodes: Record<string, unknown> = {};
  for (const n of Object.values(map.nodes)) {
    nodes[n.id] = {
      ...n,
      label: nodeLabel(n),
      screenshot: screenshotFiles[n.id],
      coverage: nodeCoverage(map, n.id, idx),
      pathFromRoot: paths[n.id] ?? null,
    };
  }
  const elements: Record<string, unknown> = {};
  for (const el of Object.values(map.elements)) {
    const { status, inherited } = elementStatus(el, idx);
    elements[el.id] = {
      ...el,
      status,
      statusInherited: inherited || undefined,
      clickScreenshot: clickFiles[el.id],
      leadsTo: (idx.edgesByElement.get(el.id) ?? []).map((e) => ({
        edge: e.id,
        to: e.to,
        outcome: e.outcome,
        hits: e.hits,
      })),
    };
  }
  return {
    schemaVersion: SCHEMA_VERSION,
    kind: 'sitemap-recorder-export',
    exportedAt: new Date().toISOString(),
    origin: map.origin,
    rootId: map.rootId,
    shadowSeparator: SHADOW_SEP,
    notes: [
      "Selectors of type css/id/testid/href may contain ' >>> ' between shadow-DOM boundaries; Playwright's css engine pierces open shadow roots, so replace ' >>> ' with a space.",
      "Selectors of type text use Playwright's :has-text() syntax.",
      'Dismiss every entry in `interrupts` (click interrupt.dismiss) before interacting with the page.',
      'Nodes with requiresAuth need a logged-in session; nodes with auth are login pages.',
    ],
    rules: map.rules,
    aliases: map.aliases ?? {},
    summary: {
      nodes: Object.keys(map.nodes).length,
      edges: Object.keys(map.edges).length,
      elements: Object.keys(map.elements).length,
      coverage: siteCoverage(map, idx),
    },
    nodes,
    elements,
    edges: map.edges,
    interrupts: map.interrupts,
    unvisitedLinks: unvisitedTargets(map),
    createdAt: map.createdAt,
    updatedAt: map.updatedAt,
  };
}

export interface ViewerData {
  map: SiteMap;
  /** node id -> data URL thumbnail */
  shots: Record<string, string>;
  exportedAt: string;
}
