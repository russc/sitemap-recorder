/** Rebuilds the whole SVG mindmap (and the detail panel) from the current state. */
import { buildTree } from '../shared/tree';
import { nodeCard } from './card';
import { renderDetail } from './detail';
import { edgeMarkup } from './edges';
import { Bounds, computeLayout } from './layout';
import { map, options, searchMatches } from './state';

/** Bounding box of the last drawn graph; used by "fit" and "export SVG". */
export const lastDrawn: { bounds: Bounds } = {
  bounds: { x0: 0, y0: 0, x1: 1000, y1: 700 },
};

export const graphContent = () =>
  document.getElementById('graph-content') as unknown as SVGGElement;

export function redraw() {
  const { root, crossLinks } = buildTree(map, {
    includeOverlays: options.showOverlays,
    includeGhosts: options.showGhosts,
  });
  const layout = computeLayout(root, options.layout);
  lastDrawn.bounds = layout.bounds;

  const matches = searchMatches();
  const edges = edgeMarkup(layout.placed, crossLinks);
  const cards = [...layout.placed.values()].map((placed) => nodeCard(placed, matches)).join('');

  // draw order: cross-links, tree edges, cards, labels (labels on top)
  graphContent().innerHTML = `
    <g>${edges.crossLinks}</g>
    <g>${edges.treeEdges}</g>
    <g>${cards}</g>
    <g>${edges.labels}</g>`;

  renderDetail();
}
