/** Rebuilds the whole SVG mindmap (and the detail panel) from the current state. */
import { buildTree } from '../shared/tree';
import { nodeCard } from './card';
import { renderCatalog } from './catalog';
import { renderDetail } from './detail';
import { edgeMarkup } from './edges';
import { Bounds, computeLayout } from './layout';
import { designSystem, map, options, searchMatches } from './state';

/** Bounding box of the last drawn graph; used by "fit" and "export SVG". */
export const lastDrawn: { bounds: Bounds } = {
  bounds: { x0: 0, y0: 0, x1: 1000, y1: 700 },
};

export const graphContent = () =>
  document.getElementById('graph-content') as unknown as SVGGElement;

function showView() {
  const catalog = options.view === 'catalog';
  document.getElementById('graph')!.style.display = catalog ? 'none' : '';
  document.getElementById('catalog')!.style.display = catalog ? '' : 'none';
}

export function redraw() {
  showView();
  if (options.view === 'catalog') renderCatalog();
  else drawMindmap();
  renderDetail();
}

function drawMindmap() {
  const root = buildTree(map, designSystem, {
    components: options.showComponents,
    overlays: options.showOverlays,
  });
  const layout = computeLayout(root, options.layout);
  lastDrawn.bounds = layout.bounds;

  const matches = searchMatches();
  const cards = [...layout.placed.values()].map((placed) => nodeCard(placed, matches)).join('');

  // draw order: lines first, then the cards on top
  graphContent().innerHTML = `
    <g>${edgeMarkup(layout.placed)}</g>
    <g>${cards}</g>`;
}
