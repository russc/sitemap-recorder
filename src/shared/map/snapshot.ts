/** Merging one observed page state into the map and attributing the user's last click. */
import type { Change, Ctx, EdgeOutcome, PendingClick, SiteMap, SnapshotInput } from '../types';
import {
  ATTRIBUTION_WINDOW_MS,
  ctxNodeId,
  nodeLabel,
  overlayNodeId,
  pageNodeId,
  routeFor,
} from './basics';
import { addEdge, resolveNoop, upsertElements, upsertInterrupts } from './upsert';

export interface SnapshotResult {
  ctx: Ctx;
  changes: Change[];
  newNodes: string[];
  ctxChanged: boolean;
  /** true when the pending click was resolved by this snapshot */
  consumed: boolean;
}

/**
 * Idempotent merge of one observed page state into the map. Only genuinely new
 * nodes/elements/edges are added; known ones just refresh `lastSeen`/hit counts.
 */
export function applySnapshot(
  map: SiteMap,
  snap: SnapshotInput,
  prev: Ctx | null,
  pending: PendingClick | null,
): SnapshotResult {
  const ts = snap.ts;
  const changes: Change[] = [];
  const newNodes: string[] = [];
  const route = routeFor(map, snap.url);
  const pid = pageNodeId(route);

  let page = map.nodes[pid];
  if (!page) {
    page = {
      id: pid,
      kind: 'page',
      route,
      url: snap.url,
      title: snap.title,
      firstSeen: ts,
      lastSeen: ts,
      visits: 0,
      requiresAuth: snap.loggedIn || undefined,
    };
    map.nodes[pid] = page;
    newNodes.push(pid);
    if (!map.rootId) map.rootId = pid;
    changes.push({ kind: 'newPage', text: `NEW page ${route}`, nodeId: pid, ts });
  }
  page.lastSeen = ts;
  if (snap.title) page.title = snap.title;
  if (snap.hasPassword && !snap.overlay) page.auth = true;

  const ctx: Ctx = { pageId: pid };
  if (snap.overlay) {
    const oid = overlayNodeId(pid, snap.overlay.sig);
    let ov = map.nodes[oid];
    if (!ov) {
      ov = {
        id: oid,
        kind: 'overlay',
        route,
        url: snap.url,
        title: snap.overlay.title,
        overlaySig: snap.overlay.sig,
        overlayTag: snap.overlay.tag,
        parentId: pid,
        firstSeen: ts,
        lastSeen: ts,
        visits: 0,
        requiresAuth: snap.loggedIn || undefined,
      };
      map.nodes[oid] = ov;
      newNodes.push(oid);
      changes.push({
        kind: 'newOverlay',
        text: `NEW overlay ${nodeLabel(ov)} on ${route}`,
        nodeId: oid,
        ts,
      });
    }
    ov.lastSeen = ts;
    if (snap.overlay.title) ov.title = snap.overlay.title;
    ctx.overlayId = oid;
  }
  const cid = ctxNodeId(ctx);
  const prevCid = prev ? ctxNodeId(prev) : null;
  const ctxChanged = prevCid !== cid;
  if (ctxChanged) {
    map.nodes[cid].visits++;
    if (!newNodes.includes(cid)) {
      changes.push({
        kind: 'revisit',
        text: `Known ${map.nodes[cid].kind}: ${nodeLabel(map.nodes[cid])}`,
        nodeId: cid,
        ts,
      });
    }
  }

  if (snap.interrupts?.length) upsertInterrupts(map, snap.interrupts, ts, changes);

  const created = upsertElements(map, cid, snap.elements, ts);
  if (created > 0 && !newNodes.includes(cid)) {
    changes.push({
      kind: 'newElements',
      text: `${created} new element(s) on ${nodeLabel(map.nodes[cid])}`,
      nodeId: cid,
      ts,
    });
  }

  let consumed = false;
  if (pending && map.elements[pending.elementId]) {
    const within = ts - pending.ts <= ATTRIBUTION_WINDOW_MS;
    if (within && prev && prevCid === pending.fromCtxId && ctxChanged) {
      let outcome: EdgeOutcome = 'navigates';
      if (prev.pageId === ctx.pageId) {
        if (ctx.overlayId && !prev.overlayId) outcome = 'opensOverlay';
        else if (!ctx.overlayId && prev.overlayId) outcome = 'closesOverlay';
      }
      const { isNew } = addEdge(map, pending.fromCtxId, pending.elementId, cid, outcome, ts);
      const el = map.elements[pending.elementId];
      const text = `"${el.label || el.tag}" ${nodeLabel(map.nodes[pending.fromCtxId])} -> ${nodeLabel(map.nodes[cid])}`;
      changes.push({
        kind: isNew ? 'newEdge' : 'knownEdge',
        text: `${isNew ? 'NEW link' : 'Known link'} ${text}`,
        ts,
      });
      consumed = true;
    } else if (
      within &&
      pending.navigating &&
      !ctxChanged &&
      prevCid === pending.fromCtxId &&
      ts - pending.ts > 300
    ) {
      resolveNoop(map, pending.elementId);
      changes.push({
        kind: 'noop',
        text: `Click did nothing observable: "${map.elements[pending.elementId].label}"`,
        ts,
      });
      consumed = true;
    }
  }
  map.updatedAt = ts;
  return { ctx, changes, newNodes, ctxChanged, consumed };
}
