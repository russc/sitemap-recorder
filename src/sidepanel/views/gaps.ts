/** Gaps: links whose target was never visited, and nodes that still have unclicked elements. */
import { isOpen } from '../store';
import { nodeCoverage, nodeLabel, unvisitedTargets } from '../../shared/sitemap';
import { esc } from '../html';
import type { ViewContext } from './context';

function unvisitedSection(targets: ReturnType<typeof unvisitedTargets>): string {
  const rows = targets.map((target) => {
    const sources = target.from
      .slice(0, 2)
      .map((f) => f.label)
      .join(', ');
    return `
      <div class="item">
        <div class="grow" title="${esc(target.url)}">
          <b>${esc(target.route)}</b>
          <span class="muted">from ${target.from.length}: ${esc(sources)}</span>
        </div>
        <button class="small" data-act="open" data-url="${esc(target.url)}">Open</button>
      </div>`;
  });
  return rows.join('') || '<div class="muted">None.</div>';
}

function nodesWithGaps({ map, index }: ViewContext) {
  return Object.values(map.nodes)
    .map((node) => ({ node, coverage: nodeCoverage(map, node.id, index) }))
    .filter((entry) => entry.coverage.unseen > 0)
    .sort((a, b) => b.coverage.unseen - a.coverage.unseen);
}

export function gapsView(ctx: ViewContext): string {
  const unvisited = unvisitedTargets(ctx.map);
  const gaps = nodesWithGaps(ctx);

  const gapRows = gaps.map(({ node, coverage }) => {
    const openButton =
      node.kind === 'page'
        ? `<button class="small" data-act="open" data-url="${esc(node.url)}">Open</button>`
        : '';
    return `
      <div class="item">
        <div class="grow" title="${esc(node.url)}">${esc(nodeLabel(node))}</div>
        <span class="pill bad">${coverage.unseen} unseen</span>
        ${openButton}
        <button class="small" data-act="select-node" data-id="${esc(node.id)}">Edit</button>
      </div>`;
  });

  return `
    <details data-section="gaps" ${isOpen('gaps')}>
      <summary>Gaps (${gaps.length} nodes with unseen elements, ${unvisited.length} unvisited links)</summary>

      <h3>Linked but never visited</h3>
      <div class="list">${unvisitedSection(unvisited)}</div>

      <h3>Nodes with unseen elements</h3>
      <div class="list">${gapRows.join('') || '<div class="muted">None.</div>'}</div>
    </details>`;
}
