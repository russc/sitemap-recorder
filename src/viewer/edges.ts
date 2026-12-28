/** SVG markup for the links between cards: spanning-tree edges, cross-links and their labels. */
import type { CrossLink } from '../shared/tree';
import { CARD_W } from './constants';
import { cardEdgePoint, Placed } from './layout';
import { labelFor, options } from './state';
import { esc, truncate } from './util';

export interface EdgeMarkup {
  /** curved dashed lines for links that are not part of the spanning tree */
  crossLinks: string;
  /** the spanning tree itself */
  treeEdges: string;
  /** text labels, drawn last so they sit on top */
  labels: string;
}

function labelText(labels: string[], max: number): string {
  const extra = labels.length > 1 ? ` +${labels.length - 1}` : '';
  return truncate(labels[0], max) + extra;
}

function edgeLabel(x: number, y: number, text: string, extraClass = ''): string {
  return `<text class="edge-label ${extraClass}" x="${x}" y="${y}" text-anchor="middle">${esc(text)}</text>`;
}

/** Path from a parent card to a child card in the spanning tree. */
function treeEdgePath(parent: Placed, child: Placed): { path: string; midX: number; midY: number } {
  if (options.layout === 'horizontal') {
    const startX = parent.x + CARD_W / 2;
    const endX = child.x - CARD_W / 2;
    const midX = (startX + endX) / 2;
    return {
      path: `M${startX},${parent.y} C${midX},${parent.y} ${midX},${child.y} ${endX},${child.y}`,
      midX,
      midY: (parent.y + child.y) / 2,
    };
  }

  const [startX, startY] = cardEdgePoint(parent, child);
  const [endX, endY] = cardEdgePoint(child, parent);
  return {
    path: `M${startX},${startY} L${endX},${endY}`,
    midX: (startX + endX) / 2,
    midY: (startY + endY) / 2,
  };
}

function treeEdges(placed: Map<string, Placed>): { edges: string[]; labels: string[] } {
  const edges: string[] = [];
  const labels: string[] = [];

  for (const child of placed.values()) {
    const parentNode = child.node.parent;
    if (!parentNode) continue;

    const parent = placed.get(parentNode.data.id)!;
    const via = child.node.data.via;
    const classes = ['edge'];
    if (via?.outcome === 'opensOverlay') classes.push('overlay');
    if (via?.outcome === 'implicit') classes.push('implicit');

    const { path, midX, midY } = treeEdgePath(parent, child);
    edges.push(`<path class="${classes.join(' ')}" d="${path}" marker-end="url(#arrow-edge)"/>`);

    if (options.showEdgeLabels && via?.labels.length) {
      labels.push(edgeLabel(midX, midY, labelText(via.labels, 26)));
    }
  }
  return { edges, labels };
}

function crossLinkEdges(
  links: CrossLink[],
  placed: Map<string, Placed>,
): { edges: string[]; labels: string[] } {
  const edges: string[] = [];
  const labels: string[] = [];

  links.forEach((link, i) => {
    const from = placed.get(link.from);
    const to = placed.get(link.to);
    if (!from || !to) return; // hidden inside a collapsed branch

    const [sx, sy] = cardEdgePoint(from, to);
    const [tx, ty] = cardEdgePoint(to, from);

    // bend the curve sideways, alternating direction so neighbouring links do not overlap
    const dx = tx - sx;
    const dy = ty - sy;
    const length = Math.hypot(dx, dy) || 1;
    const bend = Math.min(160, 40 + length * 0.18) * (i % 2 ? 1 : -1);
    const cx = (sx + tx) / 2 - (dy / length) * bend;
    const cy = (sy + ty) / 2 + (dx / length) * bend;

    const classes = ['cross'];
    if (link.back) classes.push('back');
    if (to.node.data.kind === 'ghost') classes.push('ghostlink');
    const marker = link.back ? 'arrow-back' : 'arrow-cross';
    const tooltip = `${labelFor(link.from)} -> ${labelFor(link.to)}: ${link.labels.join(', ')}`;

    edges.push(`
      <path class="${classes.join(' ')}" d="M${sx},${sy} Q${cx},${cy} ${tx},${ty}"
            marker-end="url(#${marker})"><title>${esc(tooltip)}</title></path>`);

    if (options.showEdgeLabels && link.labels.length) {
      // midpoint of the quadratic curve
      const mx = 0.25 * sx + 0.5 * cx + 0.25 * tx;
      const my = 0.25 * sy + 0.5 * cy + 0.25 * ty;
      labels.push(edgeLabel(mx, my, labelText(link.labels, 22), 'cross-label'));
    }
  });
  return { edges, labels };
}

export function edgeMarkup(placed: Map<string, Placed>, crossLinks: CrossLink[]): EdgeMarkup {
  const tree = treeEdges(placed);
  const cross = options.showCrossLinks
    ? crossLinkEdges(crossLinks, placed)
    : { edges: [], labels: [] };

  return {
    crossLinks: cross.edges.join(''),
    treeEdges: tree.edges.join(''),
    labels: [...tree.labels, ...cross.labels].join(''),
  };
}
