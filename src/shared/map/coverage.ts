/** Coverage: which elements were clicked, per node, per site and for the heatmap. */
import type {
  Coverage,
  CoverageEntry,
  Ctx,
  ElementStatus,
  MapEdge,
  MapElement,
  SiteMap,
} from '../types';
import { ctxNodeId, nodeLabel, routeFor, SHARED_MIN_NODES } from './basics';

export interface MapIndex {
  edgesByElement: Map<string, MapEdge[]>;
  elementsByFp: Map<string, MapElement[]>;
  elementsByNode: Map<string, MapElement[]>;
}

export function buildIndex(map: SiteMap): MapIndex {
  const edgesByElement = new Map<string, MapEdge[]>();
  for (const e of Object.values(map.edges)) {
    const l = edgesByElement.get(e.elementId);
    if (l) l.push(e);
    else edgesByElement.set(e.elementId, [e]);
  }
  const elementsByFp = new Map<string, MapElement[]>();
  const elementsByNode = new Map<string, MapElement[]>();
  for (const el of Object.values(map.elements)) {
    const a = elementsByFp.get(el.fp);
    if (a) a.push(el);
    else elementsByFp.set(el.fp, [el]);
    const b = elementsByNode.get(el.nodeId);
    if (b) b.push(el);
    else elementsByNode.set(el.nodeId, [el]);
  }
  return { edgesByElement, elementsByFp, elementsByNode };
}

function ownStatus(el: MapElement, idx: MapIndex): ElementStatus {
  if (el.ignored) return 'ignored';
  if (el.blocked) return 'blocked';
  if (el.manualCovered || idx.edgesByElement.has(el.id)) return 'covered';
  if (el.externalClicks > 0) return 'external';
  if (el.noopClicks > 0) return 'noop';
  return 'unseen';
}

export function elementStatus(
  el: MapElement,
  idx: MapIndex,
): { status: ElementStatus; inherited: boolean } {
  const own = ownStatus(el, idx);
  if (own !== 'unseen') return { status: own, inherited: false };
  const group = idx.elementsByFp.get(el.fp) ?? [];
  if (
    group.length >= SHARED_MIN_NODES &&
    new Set(group.map((g) => g.nodeId)).size >= SHARED_MIN_NODES
  ) {
    for (const want of ['covered', 'external', 'noop'] as ElementStatus[]) {
      if (group.some((g) => g !== el && ownStatus(g, idx) === want))
        return { status: want, inherited: true };
    }
  }
  return { status: 'unseen', inherited: false };
}

export interface NodeCoverage {
  total: number;
  resolved: number;
  unseen: number;
  ignored: number;
  blocked: number;
}

export function nodeCoverage(
  map: SiteMap,
  nodeId: string,
  idx: MapIndex = buildIndex(map),
): NodeCoverage {
  const out: NodeCoverage = { total: 0, resolved: 0, unseen: 0, ignored: 0, blocked: 0 };
  for (const el of idx.elementsByNode.get(nodeId) ?? []) {
    const { status } = elementStatus(el, idx);
    if (status === 'ignored') out.ignored++;
    else if (status === 'blocked') out.blocked++;
    else if (status === 'unseen') {
      out.unseen++;
      out.total++;
    } else {
      out.resolved++;
      out.total++;
    }
  }
  return out;
}

export function siteCoverage(map: SiteMap, idx: MapIndex = buildIndex(map)): NodeCoverage {
  const sum: NodeCoverage = { total: 0, resolved: 0, unseen: 0, ignored: 0, blocked: 0 };
  for (const id of Object.keys(map.nodes)) {
    const c = nodeCoverage(map, id, idx);
    sum.total += c.total;
    sum.resolved += c.resolved;
    sum.unseen += c.unseen;
    sum.ignored += c.ignored;
    sum.blocked += c.blocked;
  }
  return sum;
}

export function contextCoverage(map: SiteMap, ctx: Ctx, idx: MapIndex = buildIndex(map)): Coverage {
  const cid = ctxNodeId(ctx);
  const entries: Record<string, CoverageEntry> = {};
  for (const el of idx.elementsByNode.get(cid) ?? []) {
    const { status, inherited } = elementStatus(el, idx);
    const targets = (idx.edgesByElement.get(el.id) ?? []).map((e) => nodeLabel(map.nodes[e.to]));
    entries[el.fp] = { status, clicks: el.clicks, targets, inherited: inherited || undefined };
  }
  const nc = nodeCoverage(map, cid, idx);
  return {
    ctxId: cid,
    nodeLabel: nodeLabel(map.nodes[cid]),
    total: nc.total,
    covered: nc.resolved,
    unseen: nc.unseen,
    entries,
  };
}

export interface UnvisitedTarget {
  route: string;
  url: string;
  from: { nodeId: string; elementId: string; label: string }[];
}

/** Same-origin links that exist in the UI but whose destination has never been visited. */
export function unvisitedTargets(map: SiteMap): UnvisitedTarget[] {
  const known = new Set<string>();
  for (const n of Object.values(map.nodes)) if (n.kind === 'page') known.add(n.route);
  const out = new Map<string, UnvisitedTarget>();
  for (const el of Object.values(map.elements)) {
    if (el.ignored || !el.href) continue;
    let u: URL;
    try {
      u = new URL(el.href);
    } catch {
      continue;
    }
    if (!/^https?:$/.test(u.protocol) || u.origin !== map.origin) continue;
    const node = map.nodes[el.nodeId];
    if (!node) continue;
    const route = routeFor(map, el.href);
    if (route === node.route || known.has(route)) continue;
    const t = out.get(route) ?? { route, url: el.href, from: [] };
    t.from.push({ nodeId: el.nodeId, elementId: el.id, label: el.label });
    out.set(route, t);
  }
  return [...out.values()].sort(
    (a, b) => b.from.length - a.from.length || a.route.localeCompare(b.route),
  );
}
