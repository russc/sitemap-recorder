/** SVG markup for one node in the mindmap: a page card, an overlay, a component, or the virtual root. */
import type { TreeNode } from '../shared/tree';
import {
  CARD_H,
  CARD_W,
  COLOR_MAPPED,
  COLOR_OVERLAY,
  COLOR_PAGE,
  COLOR_PLAIN,
  COLOR_UNMAPPED,
  IMAGE_H,
} from './constants';
import type { Placed } from './layout';
import { collapsed, data, designSystem, designSystemNameOf, map, options, ui } from './state';
import { esc, truncate } from './util';

function outlineColor(node: TreeNode): string {
  if (node.kind === 'overlay') return COLOR_OVERLAY;
  if (node.kind === 'page') return COLOR_PAGE;
  if (node.kind === 'component') {
    if (!designSystem.length) return COLOR_PLAIN;
    return designSystemNameOf(node.id) ? COLOR_MAPPED : COLOR_UNMAPPED;
  }
  return COLOR_PAGE;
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
  const isComponent = node.kind === 'component';

  if (shot) {
    // pages show the top of the screenshot, components are shown whole
    const fit = isComponent ? 'xMidYMid meet' : 'xMidYMin slice';
    return `<image href="${shot}" x="8" y="8" width="${width}" height="${IMAGE_H}"
              preserveAspectRatio="${fit}" clip-path="url(#image-clip)"/>`;
  }
  return `
    <rect class="noshot" x="8" y="8" width="${width}" height="${IMAGE_H}" rx="5"/>
    <text class="noshot-text" x="${CARD_W / 2}" y="${8 + IMAGE_H / 2 + 4}"
          text-anchor="middle">no screenshot</text>`;
}

function tagLine(node: TreeNode): string {
  const tags: string[] = [];
  if (node.kind === 'overlay') tags.push('OVERLAY');
  if (node.kind === 'component') {
    tags.push(map.components[node.id]?.container ? 'CONTAINER' : 'COMPONENT');
  }
  if (map.pages[node.id]?.requiresAuth) tags.push('LOGIN');
  if (map.components[node.id]?.stale) tags.push('NOT FOUND');
  if (tags.length === 0) return '';

  return `<text class="node-tags" x="12" y="${IMAGE_H + 2}">${tags.join(' \u00b7 ')}</text>`;
}

export function nodeCard(placed: Placed, searchMatches: Set<string> | null): string {
  const node = placed.node.data;
  if (node.kind === 'root') return rootNode(placed);

  const classes = ['node', node.kind];
  if (ui.selected === node.id) classes.push('sel');
  if (searchMatches) classes.push(searchMatches.has(node.id) ? 'hit' : 'dim');

  const [toggleX, toggleY] = togglePosition();
  const left = placed.x - CARD_W / 2;
  const top = placed.y - CARD_H / 2;

  return `
    <g class="${classes.join(' ')}" transform="translate(${left},${top})" data-id="${esc(node.id)}">
      <rect class="card" width="${CARD_W}" height="${CARD_H}" rx="9" stroke="${outlineColor(node)}"/>
      ${screenshotArea(node)}
      ${tagLine(node)}
      <text class="node-title" x="10" y="${IMAGE_H + 26}">${esc(truncate(node.label, 30))}</text>
      <text class="node-sub" x="10" y="${IMAGE_H + 43}">${esc(truncate(node.sub, 36))}</text>
      <title>${esc(node.label)}\n${esc(node.sub)}</title>
      ${collapseToggle(node, toggleX, toggleY)}
    </g>`;
}
