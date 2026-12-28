/** "Export SVG": a stand-alone .svg of the whole graph (not just the zoomed viewport). */
import graphCss from './graph.css';
import { graphContent, lastDrawn } from './graph';
import { map } from './state';

export function exportSvg() {
  const { x0, y0, x1, y1 } = lastDrawn.bounds;
  const width = x1 - x0;
  const height = y1 - y0;

  const defs = document.querySelector('#graph defs')!.outerHTML;
  // collapse/expand buttons are interactive-only, leave them out of the picture
  const body = graphContent().innerHTML.replace(/<g class="toggle"[\s\S]*?<\/g>/g, '');

  const svg = `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" viewBox="${x0} ${y0} ${width} ${height}"
     width="${width}" height="${height}">
  <style>${graphCss}</style>
  <rect x="${x0}" y="${y0}" width="${width}" height="${height}" fill="#f8fafc"/>
  ${defs}
  <g>${body}</g>
</svg>`;

  const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = `sitemap-${new URL(map.origin).host}.svg`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 3000);
}
