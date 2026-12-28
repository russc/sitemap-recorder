import { buildIndex, nodeCoverage, NodeCoverage, nodeLabel, unvisitedTargets } from './sitemap';
import type { EdgeOutcome, MapNode, SiteMap } from './types';

export interface TreeNode {
  id: string;
  kind: 'page' | 'overlay' | 'ghost' | 'root';
  label: string;
  node?: MapNode;
  route?: string;
  coverage?: NodeCoverage;
  /** how this node was reached from its parent in the spanning tree */
  via?: { labels: string[]; outcome: EdgeOutcome | 'implicit'; hits: number };
  children: TreeNode[];
}

export interface CrossLink {
  from: string;
  to: string;
  labels: string[];
  outcome: EdgeOutcome | 'implicit';
  hits: number;
  /** points back to an ancestor (or closes an overlay) */
  back: boolean;
}

export interface TreeOptions {
  includeOverlays?: boolean;
  includeGhosts?: boolean;
}

interface Link {
  from: string;
  to: string;
  labels: string[];
  outcome: EdgeOutcome | 'implicit';
  hits: number;
}

export interface TreeResult {
  root: TreeNode;
  crossLinks: CrossLink[];
  unreachableCount: number;
}

export function buildTree(map: SiteMap, opts: TreeOptions = {}): TreeResult {
  const includeOverlays = opts.includeOverlays ?? true;
  const includeGhosts = opts.includeGhosts ?? true;
  const idx = buildIndex(map);

  const visible = (n: MapNode) => includeOverlays || n.kind === 'page';
  const eff = (id: string): string => {
    const n = map.nodes[id];
    if (!n) return id;
    return visible(n) ? id : n.parentId ? eff(n.parentId) : id;
  };

  const nodes = new Map<string, TreeNode>();
  for (const n of Object.values(map.nodes)) {
    if (!visible(n)) continue;
    nodes.set(n.id, {
      id: n.id,
      kind: n.kind,
      label: nodeLabel(n),
      node: n,
      route: n.route,
      coverage: nodeCoverage(map, n.id, idx),
      children: [],
    });
  }

  // aggregate edges by (from,to)
  const links = new Map<string, Link>();
  const addLink = (
    from: string,
    to: string,
    label: string,
    outcome: Link['outcome'],
    hits: number,
  ) => {
    if (from === to || (!nodes.has(from) && !from.startsWith('ghost|'))) return;
    const k = from + '=>' + to;
    const l = links.get(k);
    if (l) {
      if (label && !l.labels.includes(label)) l.labels.push(label);
      l.hits += hits;
      if (l.outcome === 'implicit') l.outcome = outcome;
    } else links.set(k, { from, to, labels: label ? [label] : [], outcome, hits });
  };
  const sortedEdges = Object.values(map.edges).sort((a, b) => a.firstSeen - b.firstSeen);
  for (const e of sortedEdges) {
    const from = eff(e.from);
    const to = eff(e.to);
    if (!nodes.has(from) || !nodes.has(to)) continue;
    addLink(from, to, map.elements[e.elementId]?.label ?? '', e.outcome, e.hits);
  }
  for (const n of Object.values(map.nodes)) {
    if (n.kind === 'overlay' && n.parentId && visible(n))
      addLink(eff(n.parentId), n.id, '', 'implicit', 0);
  }

  if (includeGhosts) {
    for (const g of unvisitedTargets(map)) {
      const gid = `ghost|${g.route}`;
      nodes.set(gid, { id: gid, kind: 'ghost', label: g.route, route: g.route, children: [] });
      const seen = new Set<string>();
      for (const f of g.from) {
        const from = eff(f.nodeId);
        const k = from + '|' + f.label;
        if (seen.has(k) || !nodes.has(from)) continue;
        seen.add(k);
        addLink(from, gid, f.label, 'implicit', 0);
      }
    }
  }

  const out = new Map<string, Link[]>();
  for (const l of links.values()) {
    const a = out.get(l.from);
    if (a) a.push(l);
    else out.set(l.from, [l]);
  }

  const pages = [...nodes.values()]
    .filter((n) => n.kind === 'page')
    .sort((a, b) => a.node!.firstSeen - b.node!.firstSeen);
  const startId = map.rootId && nodes.has(map.rootId) ? map.rootId : pages[0]?.id;

  const parent = new Map<string, string>();
  const used = new Set<string>();
  const reached = new Set<string>();
  const roots: TreeNode[] = [];

  const bfs = (rootId: string) => {
    const q = [rootId];
    reached.add(rootId);
    while (q.length) {
      const cur = q.shift()!;
      for (const l of out.get(cur) ?? []) {
        if (reached.has(l.to) || l.outcome === 'closesOverlay') continue;
        reached.add(l.to);
        parent.set(l.to, cur);
        used.add(l.from + '=>' + l.to);
        const child = nodes.get(l.to)!;
        child.via = { labels: l.labels, outcome: l.outcome, hits: l.hits };
        nodes.get(cur)!.children.push(child);
        q.push(l.to);
      }
    }
  };

  if (startId) {
    bfs(startId);
    roots.push(nodes.get(startId)!);
  }
  let unreachable = 0;
  for (const p of pages) {
    if (reached.has(p.id)) continue;
    unreachable++;
    bfs(p.id);
    roots.push(p);
  }
  // overlays/ghosts that nothing reached (should not happen) hang off the virtual root
  for (const n of nodes.values()) {
    if (!reached.has(n.id) && n.kind !== 'page') {
      reached.add(n.id);
      roots.push(n);
    }
  }

  const root: TreeNode =
    roots.length === 1
      ? roots[0]
      : { id: 'root', kind: 'root', label: map.origin, children: roots };

  const isAncestor = (anc: string, id: string) => {
    for (let cur = parent.get(id); cur; cur = parent.get(cur)) if (cur === anc) return true;
    return false;
  };
  const crossLinks: CrossLink[] = [];
  for (const l of links.values()) {
    if (used.has(l.from + '=>' + l.to)) continue;
    if (!nodes.has(l.to) || !nodes.has(l.from)) continue;
    if (l.outcome === 'implicit' && l.hits === 0 && nodes.get(l.to)!.kind === 'ghost') {
      crossLinks.push({ ...l, back: false });
      continue;
    }
    crossLinks.push({ ...l, back: l.outcome === 'closesOverlay' || isAncestor(l.to, l.from) });
  }
  return { root, crossLinks, unreachableCount: unreachable };
}

export function countTree(n: TreeNode): number {
  return 1 + n.children.reduce((s, c) => s + countTree(c), 0);
}
