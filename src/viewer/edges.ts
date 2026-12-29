/** SVG markup for the lines between a card and its children. */
import { CARD_W } from './constants';
import { cardEdgePoint, Placed } from './layout';
import { options } from './state';

/** Path from a parent card to a child card. */
function edgePath(parent: Placed, child: Placed): string {
  if (options.layout === 'horizontal') {
    const startX = parent.x + CARD_W / 2;
    const endX = child.x - CARD_W / 2;
    const midX = (startX + endX) / 2;
    return `M${startX},${parent.y} C${midX},${parent.y} ${midX},${child.y} ${endX},${child.y}`;
  }

  const [startX, startY] = cardEdgePoint(parent, child);
  const [endX, endY] = cardEdgePoint(child, parent);
  return `M${startX},${startY} L${endX},${endY}`;
}

export function edgeMarkup(placed: Map<string, Placed>): string {
  const lines: string[] = [];

  for (const child of placed.values()) {
    const parentNode = child.node.parent;
    if (!parentNode) continue;

    const parent = placed.get(parentNode.data.id)!;
    const kind = child.node.data.kind;
    const classes = ['edge'];
    if (kind === 'overlay') classes.push('overlay');
    if (kind === 'component') classes.push('component');
    lines.push(
      `<path class="${classes.join(' ')}" d="${edgePath(parent, child)}" marker-end="url(#arrow-edge)"/>`,
    );
  }
  return lines.join('');
}
