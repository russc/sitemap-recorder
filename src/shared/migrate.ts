/**
 * Upgrades maps recorded by the first version (automatic click tracking,
 * schema 1) to the curated model. Only the pages survive; their starting
 * hierarchy is the spanning tree of the old navigation edges.
 */
import { emptyMap, pageIdFor } from './map/basics';
import { DEFAULT_RULES, PageNode, Rules, SiteMap } from './types';

interface V1Node {
  id: string;
  kind: 'page' | 'overlay';
  route: string;
  url: string;
  title?: string;
  name?: string;
  notes?: string;
  parentId?: string;
  overlaySig?: string;
  overlayTag?: string;
  requiresAuth?: boolean;
  shot?: string;
  firstSeen?: number;
  lastSeen?: number;
}

export interface V1Map {
  origin: string;
  createdAt?: number;
  updatedAt?: number;
  rootId?: string;
  nodes: Record<string, V1Node>;
  elements?: Record<string, unknown>;
  edges?: Record<string, { from: string; to: string; outcome?: string }>;
  rules?: Rules;
}

export function isV1Map(value: unknown): value is V1Map {
  const v = value as Partial<V1Map> & { pages?: unknown };
  return !!v && typeof v === 'object' && !!v.nodes && !v.pages && typeof v.origin === 'string';
}

/** The page an overlay (or page) node belongs to, as a v1 node id. */
function hostPageId(node: V1Node): string {
  if (node.kind === 'page') return node.id;
  if (node.parentId) return node.parentId;
  return /^overlay\|(page\|[^|]*)\|/.exec(node.id)?.[1] ?? node.id;
}

export function migrateV1(old: V1Map, now = Date.now()): SiteMap {
  const map = emptyMap(old.origin, old.createdAt ?? now);
  map.updatedAt = old.updatedAt ?? now;
  map.rules = { ...DEFAULT_RULES, ...(old.rules ?? {}) };

  const pages = Object.values(old.nodes).filter((n) => n.kind === 'page');
  const overlays = Object.values(old.nodes).filter((n) => n.kind === 'overlay');
  const byId = new Map(pages.map((p) => [p.id, p]));

  // spanning tree of the navigation edges, starting at the old root
  const outgoing = new Map<string, string[]>();
  for (const edge of Object.values(old.edges ?? {})) {
    if (edge.outcome && edge.outcome !== 'navigates') continue;
    const from = hostPageId(old.nodes[edge.from] ?? ({ id: edge.from, kind: 'page' } as V1Node));
    const to = edge.to;
    if (!byId.has(from) || !byId.has(to) || from === to) continue;
    outgoing.set(from, [...(outgoing.get(from) ?? []), to]);
  }
  const parentOf = new Map<string, string>();
  const order: string[] = [];
  const visit = (start: string) => {
    if (order.includes(start)) return;
    const queue = [start];
    order.push(start);
    while (queue.length) {
      const current = queue.shift()!;
      for (const next of outgoing.get(current) ?? []) {
        if (order.includes(next)) continue;
        order.push(next);
        parentOf.set(next, current);
        queue.push(next);
      }
    }
  };
  const rootId = old.rootId && byId.has(old.rootId) ? old.rootId : pages[0]?.id;
  if (rootId) visit(rootId);
  for (const page of pages) visit(page.id);

  const make = (node: V1Node, parentId: string | undefined, index: number): PageNode => ({
    id: node.kind === 'page' ? pageIdFor(node.route) : node.id,
    kind: node.kind,
    name: node.name?.trim() || node.title?.trim() || node.route || '/',
    route: node.route,
    url: node.url,
    title: node.title ?? '',
    notes: node.notes,
    parentId,
    order: index,
    requiresAuth: node.requiresAuth,
    shot: node.shot,
    createdAt: node.firstSeen ?? now,
    updatedAt: node.lastSeen ?? now,
  });

  const nextOrder = new Map<string | undefined, number>();
  const take = (parentId: string | undefined) => {
    const n = nextOrder.get(parentId) ?? 0;
    nextOrder.set(parentId, n + 1);
    return n;
  };
  for (const id of order) {
    const node = byId.get(id)!;
    const parentId = parentOf.has(id) ? pageIdFor(byId.get(parentOf.get(id)!)!.route) : undefined;
    const page = make(node, parentId, take(parentId));
    map.pages[page.id] = page;
  }
  for (const node of overlays) {
    const host = byId.get(hostPageId(node));
    if (!host) continue;
    const parentId = pageIdFor(host.route);
    const overlay = make(node, parentId, take(parentId));
    overlay.name = node.name?.trim() || node.title?.trim() || node.overlayTag || 'Overlay';
    map.pages[overlay.id] = overlay;
  }
  map.rootId = rootId && byId.has(rootId) ? pageIdFor(byId.get(rootId)!.route) : undefined;
  return map;
}
