/** Re-keying, merging, importing and deleting: operations that rewrite the whole map. */
import { normalizeUrl } from '../normalize';
import type { Interrupt, MapElement, MapNode, Rules, SiteMap } from '../types';
import { edgeIdOf, elementIdOf, emptyMap, overlayNodeId, pageNodeId } from './basics';

function mergeSelectors(a: MapElement['selectors'], b: MapElement['selectors']) {
  const seen = new Set(a.map((s) => s.type + s.value));
  return [...a, ...b.filter((s) => !seen.has(s.type + s.value))];
}

/**
 * Rebuilds one map from one or more source maps under `rules`, merging anything
 * that now maps to the same key. Used for retroactive normalization changes,
 * node merges (aliases) and importing a previous export.
 */
export function rebuild(
  sources: SiteMap[],
  rules: Rules,
  aliases: Record<string, string> = {},
): SiteMap {
  const first = sources[0];
  const out = emptyMap(first.origin, Math.min(...sources.map((s) => s.createdAt)));
  out.rules = rules;
  out.aliases = aliases;
  out.updatedAt = Math.max(...sources.map((s) => s.updatedAt));

  const elIdMaps: Record<string, string>[] = sources.map(() => ({}));
  const nodeIdMaps: Record<string, string>[] = sources.map(() => ({}));

  const mergeNode = (n: MapNode, newId: string, extra: Partial<MapNode>) => {
    const ex = out.nodes[newId];
    if (!ex) {
      out.nodes[newId] = { ...n, ...extra, id: newId };
      return;
    }
    ex.firstSeen = Math.min(ex.firstSeen, n.firstSeen);
    ex.lastSeen = Math.max(ex.lastSeen, n.lastSeen);
    ex.visits += n.visits;
    ex.name ||= n.name;
    ex.notes ||= n.notes;
    ex.shot ||= n.shot;
    ex.auth ||= n.auth;
    ex.requiresAuth ||= n.requiresAuth;
    if (!ex.title) ex.title = n.title;
  };

  sources.forEach((src, i) => {
    const nodes = Object.values(src.nodes).sort((a, b) => a.firstSeen - b.firstSeen);
    for (const n of nodes.filter((x) => x.kind === 'page')) {
      const r0 = normalizeUrl(n.url, rules);
      const route = aliases[r0] ?? r0;
      const id = pageNodeId(route);
      nodeIdMaps[i][n.id] = id;
      mergeNode(n, id, { route });
    }
    for (const n of nodes.filter((x) => x.kind === 'overlay')) {
      const parent = nodeIdMaps[i][n.parentId ?? ''];
      if (!parent) continue;
      const id = overlayNodeId(parent, n.overlaySig ?? n.title);
      nodeIdMaps[i][n.id] = id;
      mergeNode(n, id, { parentId: parent, route: out.nodes[parent]?.route ?? n.route });
    }
    if (src.rootId && nodeIdMaps[i][src.rootId] && !out.rootId)
      out.rootId = nodeIdMaps[i][src.rootId];

    for (const el of Object.values(src.elements)) {
      const nid = nodeIdMaps[i][el.nodeId];
      if (!nid) continue;
      const id = elementIdOf(nid, el.fp);
      elIdMaps[i][el.id] = id;
      const ex = out.elements[id];
      if (!ex) {
        out.elements[id] = { ...el, id, nodeId: nid, selectors: [...el.selectors] };
      } else {
        ex.firstSeen = Math.min(ex.firstSeen, el.firstSeen);
        ex.lastSeen = Math.max(ex.lastSeen, el.lastSeen);
        ex.clicks += el.clicks;
        ex.noopClicks += el.noopClicks;
        ex.externalClicks += el.externalClicks;
        ex.ignored ||= el.ignored;
        ex.blocked ||= el.blocked;
        ex.manualCovered ||= el.manualCovered;
        ex.clickShot ||= el.clickShot;
        ex.selectors = mergeSelectors(ex.selectors, el.selectors);
        ex.href ||= el.href;
      }
    }
    for (const e of Object.values(src.edges)) {
      const from = nodeIdMaps[i][e.from];
      const to = nodeIdMaps[i][e.to];
      const elementId = elIdMaps[i][e.elementId];
      if (!from || !to || !elementId) continue;
      const id = edgeIdOf(from, elementId, to);
      const ex = out.edges[id];
      if (!ex) out.edges[id] = { ...e, id, from, to, elementId };
      else {
        ex.hits += e.hits;
        ex.firstSeen = Math.min(ex.firstSeen, e.firstSeen);
        ex.lastSeen = Math.max(ex.lastSeen, e.lastSeen);
      }
    }
    for (const it of Object.values(src.interrupts)) {
      const ex = out.interrupts[it.id];
      if (!ex) out.interrupts[it.id] = { ...it };
      else {
        if (!ex.dismiss.length) ex.dismiss = it.dismiss;
        if (it.source === 'user') ex.source = 'user';
        ex.firstSeen = Math.min(ex.firstSeen, it.firstSeen);
        ex.lastSeen = Math.max(ex.lastSeen, it.lastSeen);
      }
    }
  });
  return out;
}

export const rekey = (map: SiteMap, rules: Rules) => rebuild([map], rules, map.aliases ?? {});
export const mergeMaps = (a: SiteMap, b: SiteMap) => rebuild([a, b], a.rules, a.aliases ?? {});

/** Merge page node `srcId` into `dstId` permanently (an alias survives later re-keying). */
export function mergeNodes(map: SiteMap, srcId: string, dstId: string): SiteMap {
  const src = map.nodes[srcId];
  const dst = map.nodes[dstId];
  if (!src || !dst || src.kind !== 'page' || dst.kind !== 'page' || srcId === dstId) return map;
  const aliases = { ...(map.aliases ?? {}) };
  for (const k of Object.keys(aliases)) if (aliases[k] === src.route) aliases[k] = dst.route;
  aliases[src.route] = dst.route;
  return rebuild([map], map.rules, aliases);
}

export function deleteNode(map: SiteMap, nodeId: string) {
  const doomed = new Set<string>([nodeId]);
  for (const n of Object.values(map.nodes)) if (n.parentId === nodeId) doomed.add(n.id);
  for (const id of doomed) delete map.nodes[id];
  const doomedEls = new Set<string>();
  for (const el of Object.values(map.elements)) if (doomed.has(el.nodeId)) doomedEls.add(el.id);
  for (const id of doomedEls) delete map.elements[id];
  for (const e of Object.values(map.edges)) {
    if (doomed.has(e.from) || doomed.has(e.to) || doomedEls.has(e.elementId))
      delete map.edges[e.id];
  }
  if (map.rootId && doomed.has(map.rootId))
    map.rootId = Object.values(map.nodes).find((n) => n.kind === 'page')?.id;
}

export function setRoot(map: SiteMap, nodeId: string) {
  if (map.nodes[nodeId]) map.rootId = nodeId;
}

export function snapshotInterruptDismiss(
  map: SiteMap,
  interruptId: string,
  selectors: MapElement['selectors'],
  label: string,
  force = false,
) {
  const it: Interrupt | undefined = map.interrupts[interruptId];
  if (!it) return;
  const dismissy =
    /accept|agree|allow|ok\b|okay|got it|close|dismiss|reject|decline|continue|no thanks|deny|refuse|only necessary/i.test(
      label,
    );
  if (force || dismissy || !it.dismiss.length) {
    it.dismiss = selectors;
    it.dismissLabel = label;
  }
}
