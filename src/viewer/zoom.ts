/** Pan / zoom behaviour for the graph, plus helpers to fit the view or centre on a node. */
import { select } from 'd3-selection';
import { zoom, ZoomBehavior, zoomIdentity } from 'd3-zoom';
import { CARD_H, CARD_W } from './constants';
import { lastDrawn } from './graph';
import { cssAttr } from './util';

const graphSvg = () => document.getElementById('graph') as unknown as SVGSVGElement;
const zoomLayer = () => document.getElementById('zoom-layer') as unknown as SVGGElement;

let behavior: ZoomBehavior<SVGSVGElement, unknown>;

export function setupZoom() {
  behavior = zoom<SVGSVGElement, unknown>()
    .scaleExtent([0.05, 3])
    .on('zoom', (event) => zoomLayer().setAttribute('transform', event.transform.toString()));

  select(graphSvg()).call(behavior).on('dblclick.zoom', null);
}

/** Scale and centre the whole graph inside the canvas. */
export function fitToView() {
  const svg = graphSvg();
  const viewWidth = svg.clientWidth || 1000;
  const viewHeight = svg.clientHeight || 700;

  const { x0, y0, x1, y1 } = lastDrawn.bounds;
  const graphWidth = x1 - x0;
  const graphHeight = y1 - y0;

  const scale = Math.min(1, Math.min(viewWidth / graphWidth, viewHeight / graphHeight) * 0.92);
  const tx = (viewWidth - graphWidth * scale) / 2 - x0 * scale;
  const ty = (viewHeight - graphHeight * scale) / 2 - y0 * scale;

  select(svg).call(behavior.transform, zoomIdentity.translate(tx, ty).scale(scale));
}

/** Pan so the card for `nodeId` is in the middle of the canvas. */
export function centerOnNode(nodeId: string) {
  const card = document.querySelector<SVGGElement>(`#graph-content [data-id="${cssAttr(nodeId)}"]`);
  const match = /translate\(([-\d.]+),([-\d.]+)\)/.exec(card?.getAttribute('transform') ?? '');
  if (!match) return;

  const cardCenterX = parseFloat(match[1]) + CARD_W / 2;
  const cardCenterY = parseFloat(match[2]) + CARD_H / 2;
  const svg = graphSvg();
  const scale = 0.9;

  const transform = zoomIdentity
    .translate(
      svg.clientWidth / 2 - cardCenterX * scale,
      svg.clientHeight / 2 - cardCenterY * scale,
    )
    .scale(scale);
  select(svg).call(behavior.transform, transform);
}
