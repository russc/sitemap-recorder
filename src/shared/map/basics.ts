/** Ids, keys and small helpers shared by every part of the site-map model. */
import { normalizeUrl } from '../normalize';
import type { Ctx, MapNode, SiteMap } from '../types';
import { DEFAULT_RULES, SCHEMA_VERSION } from '../types';

/** An element fingerprint seen on at least this many distinct nodes is treated as shared chrome (tab bar, header...). */
export const SHARED_MIN_NODES = 3;
/** How long after a click a state change may still be attributed to it. */
export const ATTRIBUTION_WINDOW_MS = 10000;

export function emptyMap(origin: string, ts = Date.now()): SiteMap {
  return {
    schemaVersion: SCHEMA_VERSION,
    origin,
    createdAt: ts,
    updatedAt: ts,
    nodes: {},
    elements: {},
    edges: {},
    interrupts: {},
    rules: { ...DEFAULT_RULES, templates: [], ignoredParams: [] },
    aliases: {},
  };
}

export const pageNodeId = (route: string) => `page|${route}`;
export const overlayNodeId = (pageId: string, sig: string) => `overlay|${pageId}|${sig}`;
export const elementIdOf = (nodeId: string, fp: string) => `${nodeId}#${fp}`;
export const edgeIdOf = (from: string, elementId: string, to: string) =>
  `${from}>${elementId}>${to}`;
export const ctxNodeId = (c: Ctx) => c.overlayId ?? c.pageId;

export function routeFor(map: Pick<SiteMap, 'rules' | 'aliases'>, url: string): string {
  const r = normalizeUrl(url, map.rules);
  return map.aliases?.[r] ?? r;
}

export function nodeLabel(n: MapNode | undefined): string {
  if (!n) return '?';
  if (n.name) return n.name;
  if (n.kind === 'overlay')
    return `${n.overlayTag ?? 'overlay'}: ${n.title || n.overlaySig || ''}`.trim();
  return n.route || '/';
}
