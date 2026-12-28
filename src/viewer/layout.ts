/**
 * Turns the spanning tree into x/y positions for the two layouts:
 *  - horizontal: a classic left-to-right tree
 *  - radial: a mindmap with the start page in the centre
 */
import { hierarchy, HierarchyPointNode, tree } from 'd3-hierarchy';
import type { TreeNode } from '../shared/tree';
import { CARD_H, CARD_W } from './constants';
import { collapsed, LayoutKind } from './state';

export interface Placed {
  node: HierarchyPointNode<TreeNode>;
  /** centre of the card */
  x: number;
  y: number;
}

export interface Bounds {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

export interface Layout {
  placed: Map<string, Placed>;
  bounds: Bounds;
}

export function computeLayout(root: TreeNode, kind: LayoutKind): Layout {
  // d3 only follows `children`, so returning null hides a collapsed subtree
  const h = hierarchy<TreeNode>(root, (n) => (collapsed.has(n.id) ? null : n.children));
  const placed = new Map<string, Placed>();

  if (kind === 'horizontal') placeHorizontal(h, placed);
  else placeRadial(h, placed);

  return { placed, bounds: boundsOf(placed) };
}

function placeHorizontal(h: ReturnType<typeof hierarchy<TreeNode>>, placed: Map<string, Placed>) {
  const rowHeight = CARD_H + 34;
  const columnWidth = CARD_W + 120;

  tree<TreeNode>()
    .nodeSize([rowHeight, columnWidth])(h)
    .each((node) => {
      // d3 lays out top-down; we want left-to-right, so swap the axes
      placed.set(node.data.id, { node, x: node.y, y: node.x });
    });
}

function placeRadial(h: ReturnType<typeof hierarchy<TreeNode>>, placed: Map<string, Placed>) {
  const leafCount = Math.max(1, h.leaves().length);
  const depth = Math.max(1, h.height);

  // make the outer ring long enough to fit every leaf card side by side
  const outerRadius = (leafCount * (CARD_W + 40)) / (2 * Math.PI);
  const ringSpacing = Math.max(340, outerRadius / depth);

  const laidOut = tree<TreeNode>()
    .size([2 * Math.PI, 1])
    .separation((a, b) => (a.parent === b.parent ? 1 : 1.6) / Math.max(1, a.depth))(h);

  laidOut.each((node) => {
    const radius = node.depth * ringSpacing;
    // node.x is the angle in radians
    placed.set(node.data.id, {
      node,
      x: radius * Math.sin(node.x),
      y: -radius * Math.cos(node.x),
    });
  });
}

function boundsOf(placed: Map<string, Placed>): Bounds {
  const margin = 40;
  const b = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity };

  for (const p of placed.values()) {
    b.x0 = Math.min(b.x0, p.x - CARD_W / 2);
    b.x1 = Math.max(b.x1, p.x + CARD_W / 2);
    b.y0 = Math.min(b.y0, p.y - CARD_H / 2);
    b.y1 = Math.max(b.y1, p.y + CARD_H / 2);
  }
  return { x0: b.x0 - margin, y0: b.y0 - margin, x1: b.x1 + margin, y1: b.y1 + margin };
}

/** Point where the line between two card centres leaves the `from` card. */
export function cardEdgePoint(from: Placed, to: Placed): [number, number] {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  if (dx === 0 && dy === 0) return [from.x, from.y];

  const scaleX = dx !== 0 ? CARD_W / 2 / Math.abs(dx) : Infinity;
  const scaleY = dy !== 0 ? CARD_H / 2 / Math.abs(dy) : Infinity;
  const scale = Math.min(scaleX, scaleY);
  return [from.x + dx * scale, from.y + dy * scale];
}
