/**
 * The information architecture (IA): a tree of nodes, each with an optional Web and an
 * optional Mobile version. A version is a snapshot of an annotated page: its picture
 * (stored separately as a blob) and a copy of its marks.
 *
 * Everything here is pure; storage lives in db.ts and the service worker.
 */
import type { NodeJson } from './export';
import type { Result } from './doc';
import type { Rect } from './types';

export type Slot = 'web' | 'mobile';
export const SLOTS: Slot[] = ['web', 'mobile'];
export const SLOT_LABEL: Record<Slot, string> = { web: 'Web', mobile: 'Mobile' };

/** One annotated page filed under a node. */
export interface IaVersion {
  pageKey: string;
  url: string;
  title: string;
  capturedAt: number;
  /** size of the page in CSS pixels */
  width: number;
  height: number;
  /** picture pixels per CSS pixel */
  scale: number;
  /** the marks on the page, as the element tree */
  marks: NodeJson[];
}

export interface IaNode {
  id: string;
  parentId?: string;
  title: string;
  createdAt: number;
  web?: IaVersion;
  mobile?: IaVersion;
}

export interface Ia {
  title: string;
  nodes: Record<string, IaNode>;
  updatedAt: number;
}

export const DEFAULT_IA_TITLE = 'Information architecture';

export function emptyIa(title = DEFAULT_IA_TITLE, now = Date.now()): Ia {
  return { title, nodes: {}, updatedAt: now };
}

/** Key of a node's picture in the blob store. */
export const shotKey = (nodeId: string, slot: Slot) => `${nodeId}|${slot}`;

let counter = 0;
const newId = (now: number) =>
  `n${now.toString(36)}${(counter++ % 1296).toString(36)}${Math.random().toString(36).slice(2, 5)}`;

// ---------------------------------------------------------------- operations

export const nodeList = (ia: Ia) =>
  Object.values(ia.nodes).sort((a, b) => a.createdAt - b.createdAt || a.id.localeCompare(b.id));

function isAncestor(ia: Ia, ancestorId: string, id: string): boolean {
  const seen = new Set<string>();
  for (let cur = ia.nodes[id]?.parentId; cur && !seen.has(cur); cur = ia.nodes[cur]?.parentId) {
    if (cur === ancestorId) return true;
    seen.add(cur);
  }
  return false;
}

export function addNode(
  ia: Ia,
  input: { title: string; parentId?: string },
  now = Date.now(),
  id = newId(now),
): Result<{ node: IaNode }> {
  const title = input.title.trim();
  if (!title) return { ok: false, error: 'Give the node a title.' };
  if (input.parentId && !ia.nodes[input.parentId]) return { ok: false, error: 'Unknown parent.' };
  const node: IaNode = { id, title, parentId: input.parentId || undefined, createdAt: now };
  ia.nodes[id] = node;
  ia.updatedAt = now;
  return { ok: true, node };
}

export function renameNode(
  ia: Ia,
  id: string,
  title: string,
  now = Date.now(),
): Result<{ node: IaNode }> {
  const node = ia.nodes[id];
  if (!node) return { ok: false, error: 'Unknown node.' };
  const clean = title.trim();
  if (!clean) return { ok: false, error: 'Give the node a title.' };
  node.title = clean;
  ia.updatedAt = now;
  return { ok: true, node };
}

/** Moves `id` under `parentId` (no cycles); undefined makes it top-level. */
export function setParent(
  ia: Ia,
  id: string,
  parentId: string | undefined,
  now = Date.now(),
): Result<{ node: IaNode }> {
  const node = ia.nodes[id];
  if (!node) return { ok: false, error: 'Unknown node.' };
  if (parentId) {
    if (!ia.nodes[parentId]) return { ok: false, error: 'Unknown parent.' };
    if (parentId === id || isAncestor(ia, id, parentId)) {
      return { ok: false, error: 'A node cannot be moved inside itself.' };
    }
  }
  node.parentId = parentId || undefined;
  ia.updatedAt = now;
  return { ok: true, node };
}

/** Files a snapshot of a page in the node's web or mobile slot (replacing what was there). */
export function setVersion(
  ia: Ia,
  id: string,
  slot: Slot,
  version: IaVersion,
  now = Date.now(),
): Result<{ node: IaNode; replaced?: IaVersion }> {
  const node = ia.nodes[id];
  if (!node) return { ok: false, error: 'Unknown node.' };
  if (!SLOTS.includes(slot)) return { ok: false, error: 'Unknown slot.' };
  const replaced = node[slot];
  node[slot] = version;
  ia.updatedAt = now;
  return { ok: true, node, replaced };
}

export function clearVersion(ia: Ia, id: string, slot: Slot, now = Date.now()): boolean {
  const node = ia.nodes[id];
  if (!node?.[slot]) return false;
  node[slot] = undefined;
  ia.updatedAt = now;
  return true;
}

/** Deletes a node; its children move up one level. Returns the removed node. */
export function deleteNode(ia: Ia, id: string, now = Date.now()): IaNode | undefined {
  const node = ia.nodes[id];
  if (!node) return undefined;
  for (const other of Object.values(ia.nodes)) {
    if (other.parentId === id) other.parentId = node.parentId;
  }
  delete ia.nodes[id];
  ia.updatedAt = now;
  return node;
}

// ---------------------------------------------------------------- views

export interface IaTreeNode {
  node: IaNode;
  children: IaTreeNode[];
}

export function iaTree(ia: Ia): IaTreeNode[] {
  const nodes = new Map(nodeList(ia).map((n) => [n.id, { node: n, children: [] as IaTreeNode[] }]));
  const roots: IaTreeNode[] = [];
  for (const entry of nodes.values()) {
    const parent = entry.node.parentId ? nodes.get(entry.node.parentId) : undefined;
    (parent ? parent.children : roots).push(entry);
  }
  return roots;
}

/** What the side panel needs to know about a version (no marks, no picture). */
export interface IaVersionSummary {
  url: string;
  title: string;
  capturedAt: number;
}

export interface IaNodeSummary {
  id: string;
  parentId?: string;
  title: string;
  web?: IaVersionSummary;
  mobile?: IaVersionSummary;
}

export interface IaSummary {
  title: string;
  nodes: IaNodeSummary[];
}

const summaryOf = (v?: IaVersion): IaVersionSummary | undefined =>
  v && { url: v.url, title: v.title, capturedAt: v.capturedAt };

export function summarize(ia: Ia): IaSummary {
  return {
    title: ia.title,
    nodes: nodeList(ia).map((n) => ({
      id: n.id,
      parentId: n.parentId,
      title: n.title,
      web: summaryOf(n.web),
      mobile: summaryOf(n.mobile),
    })),
  };
}

// ---------------------------------------------------------------- canvas layout

export interface LayoutOptions {
  /** the size of a node's card on the canvas */
  sizeOf: (node: IaNode) => { w: number; h: number };
  /** horizontal space between columns */
  colGap: number;
  /** vertical space between cards */
  rowGap: number;
}

export interface Layout {
  positions: Map<string, Rect>;
  /** parent to child connections */
  edges: { from: string; to: string }[];
  width: number;
  height: number;
}

/**
 * Left-to-right tree: one column per depth, leaves stacked from the top, every parent
 * centred beside its children. Cards never overlap, whatever their heights.
 */
export function layoutTree(ia: Ia, options: LayoutOptions): Layout {
  const roots = iaTree(ia);
  const sizes = new Map(nodeList(ia).map((n) => [n.id, options.sizeOf(n)]));

  // column x positions come from the widest card at each depth
  const columnWidth: number[] = [];
  const depthOf = new Map<string, number>();
  const measure = (entry: IaTreeNode, depth: number) => {
    depthOf.set(entry.node.id, depth);
    columnWidth[depth] = Math.max(columnWidth[depth] ?? 0, sizes.get(entry.node.id)!.w);
    entry.children.forEach((child) => measure(child, depth + 1));
  };
  roots.forEach((root) => measure(root, 0));
  const columnX: number[] = [];
  columnWidth.reduce((x, w, i) => {
    columnX[i] = x;
    return x + w + options.colGap;
  }, 0);

  const positions = new Map<string, Rect>();
  const edges: Layout['edges'] = [];

  /** Places the subtree starting at `top`; returns the bottom of everything it used. */
  const place = (entry: IaTreeNode, top: number): number => {
    const size = sizes.get(entry.node.id)!;
    const x = columnX[depthOf.get(entry.node.id)!];
    if (!entry.children.length) {
      positions.set(entry.node.id, { x, y: top, w: size.w, h: size.h });
      return top + size.h;
    }
    let bottom = top;
    let cursor = top;
    for (const child of entry.children) {
      bottom = place(child, cursor);
      cursor = bottom + options.rowGap;
      edges.push({ from: entry.node.id, to: child.node.id });
    }
    const first = positions.get(entry.children[0].node.id)!;
    const last = positions.get(entry.children[entry.children.length - 1].node.id)!;
    const middle = (first.y + last.y + last.h) / 2;
    const y = Math.max(top, middle - size.h / 2);
    positions.set(entry.node.id, { x, y, w: size.w, h: size.h });
    return Math.max(bottom, y + size.h);
  };

  let cursor = 0;
  for (const root of roots) cursor = place(root, cursor) + options.rowGap;

  let width = 0;
  let height = 0;
  for (const p of positions.values()) {
    width = Math.max(width, p.x + p.w);
    height = Math.max(height, p.y + p.h);
  }
  return { positions, edges, width, height };
}
