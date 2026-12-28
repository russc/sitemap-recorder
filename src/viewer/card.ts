/** SVG markup for one node in the mindmap: a page card, a ghost card, or the virtual root. */
import { nodeLabel } from '../shared/sitemap';
import type { TreeNode } from '../shared/tree';
import {
  CARD_H,
  CARD_W,
  COLOR_COVERED,
  COLOR_NONE,
  COLOR_PARTIAL,
  COLOR_UNTOUCHED,
  IMAGE_H,
} from './constants';
import type { Placed } from './layout';
import { collapsed, data, options, ui } from './state';
import { esc, truncate } from './util';

export function coverageColor(node: TreeNode): string {
  const coverage = node.coverage;
  if (node.kind === 'ghost' || !coverage || coverage.total === 0) return COLOR_NONE;
  if (coverage.unseen === 0) return COLOR_COVERED;
  return coverage.resolved === 0 ? COLOR_UNTOUCHED : COLOR_PARTIAL;
}

function countDescendants(node: TreeNode): number {
  return node.children.reduce((sum, child) => sum + 1 + countDescendants(child), 0);
}

/** The small +/- button that collapses or expands a branch. */
function collapseToggle(node: TreeNode, cx: number, cy: number): string {
  if (node.children.length === 0) return '';

  const isCollapsed = collapsed.has(node.id);
  const text = isCollapsed ? `+${countDescendants(node)}` : '\u2212';
  return `
    <g class="toggle" data-toggle="${esc(node.id)}" transform="translate(${cx},${cy})">
      <circle r="11"/>
      <text y="4" text-anchor="middle">${text}</text>
    </g>`;
}

function togglePosition(): [number, number] {
  // horizontal layouts grow to the right, radial ones outward (anywhere works; use the bottom)
  return options.layout === 'horizontal' ? [CARD_W + 14, CARD_H / 2] : [CARD_W / 2, CARD_H + 14];
}

function rootNode(placed: Placed): string {
  const node = placed.node.data;
  return `
    <g class="node root" transform="translate(${placed.x},${placed.y})" data-id="${esc(node.id)}">
      <circle r="26"/>
      <text y="5" text-anchor="middle">site</text>
      ${collapseToggle(node, 0, 38)}
    </g>`;
}

function screenshotArea(node: TreeNode): string {
  const width = CARD_W - 16;
  const shot = data.shots[node.id];

  if (shot) {
    return `<image href="${shot}" x="8" y="8" width="${width}" height="${IMAGE_H}"
              preserveAspectRatio="xMidYMin slice" clip-path="url(#image-clip)"/>`;
  }
  const message = node.kind === 'ghost' ? 'not visited yet' : 'no screenshot';
  return `
    <rect class="noshot" x="8" y="8" width="${width}" height="${IMAGE_H}" rx="5"/>
    <text class="noshot-text" x="${CARD_W / 2}" y="${8 + IMAGE_H / 2 + 4}"
          text-anchor="middle">${message}</text>`;
}

/** "x/y" pill in the top-right corner showing how many elements are covered. */
function coverageBadge(node: TreeNode): string {
  const coverage = node.coverage;
  if (!coverage || coverage.total === 0) return '';

  return `
    <g transform="translate(${CARD_W - 8},8)">
      <rect x="-44" y="-2" width="44" height="18" rx="9" fill="${coverageColor(node)}"/>
      <text class="badge-text" x="-22" y="11" text-anchor="middle">
        ${coverage.resolved}/${coverage.total}
      </text>
    </g>`;
}

function tagLine(node: TreeNode): string {
  const tags: string[] = [];
  if (node.node?.auth) tags.push('LOGIN');
  if (node.node?.requiresAuth) tags.push('AUTH');
  if (node.node?.kind === 'overlay') tags.push('OVERLAY');
  if (tags.length === 0) return '';

  return `<text class="node-tags" x="12" y="${IMAGE_H + 2}">${tags.join(' \u00b7 ')}</text>`;
}

function titleOf(node: TreeNode): string {
  if (node.kind === 'ghost' || !node.node) return node.label;
  return node.node.name || node.node.title || nodeLabel(node.node);
}

function subtitleOf(node: TreeNode): string {
  if (node.kind === 'ghost') return 'linked, never opened';
  const n = node.node;
  if (n?.kind === 'overlay') return `${n.overlayTag ?? 'overlay'} on ${n.route}`;
  return n?.route ?? '';
}

export function nodeCard(placed: Placed, searchMatches: Set<string> | null): string {
  const node = placed.node.data;
  if (node.kind === 'root') return rootNode(placed);

  const classes = ['node', node.kind];
  if (ui.selected === node.id) classes.push('sel');
  if (searchMatches) classes.push(searchMatches.has(node.id) ? 'hit' : 'dim');

  const title = titleOf(node);
  const [toggleX, toggleY] = togglePosition();
  const left = placed.x - CARD_W / 2;
  const top = placed.y - CARD_H / 2;

  return `
    <g class="${classes.join(' ')}" transform="translate(${left},${top})" data-id="${esc(node.id)}">
      <rect class="card" width="${CARD_W}" height="${CARD_H}" rx="9" stroke="${coverageColor(node)}"/>
      ${screenshotArea(node)}
      ${coverageBadge(node)}
      ${tagLine(node)}
      <text class="node-title" x="10" y="${IMAGE_H + 26}">${esc(truncate(title, 30))}</text>
      <text class="node-sub" x="10" y="${IMAGE_H + 43}">${esc(truncate(subtitleOf(node), 36))}</text>
      <title>${esc(title)}\n${esc(node.node?.url ?? node.route ?? '')}</title>
      ${collapseToggle(node, toggleX, toggleY)}
    </g>`;
}
