/** Adding things to the map: elements, clicks, edges and interrupts (all idempotent). */
import type {
  Change,
  EdgeOutcome,
  ElementInput,
  InterruptHit,
  MapEdge,
  MapElement,
  SiteMap,
} from '../types';
import { edgeIdOf, elementIdOf } from './basics';

export function upsertElements(
  map: SiteMap,
  nodeId: string,
  inputs: ElementInput[],
  ts: number,
): number {
  let created = 0;
  for (const inp of inputs) {
    const id = elementIdOf(nodeId, inp.fp);
    const el = map.elements[id];
    if (!el) {
      created++;
      map.elements[id] = {
        id,
        nodeId,
        fp: inp.fp,
        tag: inp.tag,
        ionType: inp.ionType,
        role: inp.role,
        label: inp.label,
        href: inp.href,
        selectors: inp.selectors,
        rect: inp.rect,
        firstSeen: ts,
        lastSeen: ts,
        clicks: 0,
        noopClicks: 0,
        externalClicks: 0,
      };
    } else {
      el.lastSeen = ts;
      if (inp.rect) el.rect = inp.rect;
      if (inp.selectors.length) el.selectors = inp.selectors;
      if (inp.href) el.href = inp.href;
      if (inp.label) el.label = inp.label;
    }
  }
  map.updatedAt = ts;
  return created;
}

export function registerClick(
  map: SiteMap,
  nodeId: string,
  input: ElementInput,
  ts: number,
  opts: { external?: boolean } = {},
): MapElement {
  upsertElements(map, nodeId, [input], ts);
  const el = map.elements[elementIdOf(nodeId, input.fp)];
  el.clicks++;
  if (opts.external) el.externalClicks++;
  return el;
}

export function resolveNoop(map: SiteMap, elementId: string): boolean {
  const el = map.elements[elementId];
  if (!el) return false;
  el.noopClicks++;
  return true;
}

export function addEdge(
  map: SiteMap,
  from: string,
  elementId: string,
  to: string,
  outcome: EdgeOutcome,
  ts: number,
): { edge: MapEdge; isNew: boolean } {
  const id = edgeIdOf(from, elementId, to);
  const ex = map.edges[id];
  if (ex) {
    ex.hits++;
    ex.lastSeen = ts;
    return { edge: ex, isNew: false };
  }
  const edge: MapEdge = { id, from, elementId, to, outcome, hits: 1, firstSeen: ts, lastSeen: ts };
  map.edges[id] = edge;
  return { edge, isNew: true };
}

export function upsertInterrupts(
  map: SiteMap,
  hits: InterruptHit[],
  ts: number,
  changes?: Change[],
) {
  for (const h of hits) {
    const ex = map.interrupts[h.id];
    if (ex) {
      ex.lastSeen = ts;
      if (h.root.length && ex.source === 'auto') ex.root = h.root;
    } else {
      map.interrupts[h.id] = {
        id: h.id,
        type: h.type,
        label: h.label,
        source: h.source,
        root: h.root,
        dismiss: [],
        firstSeen: ts,
        lastSeen: ts,
      };
      changes?.push({ kind: 'interrupt', text: `Detected ${h.type} interrupt: ${h.label}`, ts });
    }
  }
}
