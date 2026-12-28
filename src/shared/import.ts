import { DEFAULT_RULES, MapElement, MapNode, SCHEMA_VERSION, SiteMap } from './types';

const NODE_KEYS: (keyof MapNode)[] = [
  'id',
  'kind',
  'route',
  'url',
  'title',
  'name',
  'notes',
  'parentId',
  'overlaySig',
  'overlayTag',
  'shot',
  'auth',
  'requiresAuth',
  'firstSeen',
  'lastSeen',
  'visits',
];
const ELEMENT_KEYS: (keyof MapElement)[] = [
  'id',
  'nodeId',
  'fp',
  'tag',
  'ionType',
  'role',
  'label',
  'href',
  'selectors',
  'rect',
  'firstSeen',
  'lastSeen',
  'clicks',
  'noopClicks',
  'externalClicks',
  'ignored',
  'blocked',
  'manualCovered',
  'clickShot',
];

function pick<T extends object>(src: Record<string, unknown>, keys: (keyof T)[]): T {
  const out: Record<string, unknown> = {};
  for (const k of keys) if (src[k as string] !== undefined) out[k as string] = src[k as string];
  return out as T;
}

/** Validates + sanitizes either an internal SiteMap or a `sitemap.json` export into a SiteMap. */
export function parseImport(raw: unknown): SiteMap {
  const r = raw as Record<string, any> | null;
  if (
    !r ||
    typeof r !== 'object' ||
    typeof r.origin !== 'string' ||
    !r.nodes ||
    !r.elements ||
    !r.edges
  ) {
    throw new Error('Not a sitemap export (missing origin/nodes/elements/edges).');
  }
  const now = Date.now();
  const nodes: SiteMap['nodes'] = {};
  for (const n of Object.values<any>(r.nodes)) nodes[n.id] = pick<MapNode>(n, NODE_KEYS);
  const elements: SiteMap['elements'] = {};
  for (const e of Object.values<any>(r.elements)) {
    const el = pick<MapElement>(e, ELEMENT_KEYS);
    el.clicks ??= 0;
    el.noopClicks ??= 0;
    el.externalClicks ??= 0;
    el.selectors ??= [];
    elements[el.id] = el;
  }
  const edges: SiteMap['edges'] = {};
  for (const e of Object.values<any>(r.edges)) {
    edges[e.id] = {
      id: e.id,
      from: e.from,
      elementId: e.elementId,
      to: e.to,
      outcome: e.outcome,
      hits: e.hits ?? 1,
      firstSeen: e.firstSeen ?? now,
      lastSeen: e.lastSeen ?? now,
    };
  }
  return {
    schemaVersion: SCHEMA_VERSION,
    origin: r.origin,
    createdAt: r.createdAt ?? now,
    updatedAt: r.updatedAt ?? now,
    rootId: r.rootId,
    nodes,
    elements,
    edges,
    interrupts: r.interrupts ?? {},
    rules: { ...DEFAULT_RULES, ...(r.rules ?? {}) },
    aliases: r.aliases ?? {},
  };
}
