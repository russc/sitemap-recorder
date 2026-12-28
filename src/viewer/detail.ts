/** The right-hand panel: site overview, or details of the selected page / overlay / ghost link. */
import {
  elementStatus,
  nodeCoverage,
  nodeLabel,
  siteCoverage,
  unvisitedTargets,
} from '../shared/sitemap';
import type { MapElement, MapNode } from '../shared/types';
import { data, index, labelFor, map, paths, ui } from './state';
import { esc, shortPath, truncate } from './util';

const detailEl = () => document.getElementById('detail')!;

/** A link that selects another node when clicked (handled in index.ts via data-goto). */
function nodeLink(id: string): string {
  return `<a href="#" data-goto="${esc(id)}">${esc(labelFor(id))}</a>`;
}

function statusPill(status: string): string {
  return `<span class="pill s-${status}">${status}</span>`;
}

function listItems(items: string[], emptyText = 'none'): string {
  if (items.length === 0) return `<li class="muted">${emptyText}</li>`;
  return items.map((html) => `<li>${html}</li>`).join('');
}

// ---------------------------------------------------------------- overview (nothing selected)

function overview(): string {
  const coverage = siteCoverage(map, index);
  const nodes = Object.values(map.nodes);
  const pageCount = nodes.filter((n) => n.kind === 'page').length;
  const overlayCount = nodes.length - pageCount;
  const percent = coverage.total ? Math.round((coverage.resolved / coverage.total) * 100) : 0;
  const interrupts = Object.values(map.interrupts);
  const unvisited = unvisitedTargets(map);

  const interruptItems = interrupts.map(
    (i) => `<b>${esc(i.type)}</b> ${esc(i.label)}
            <span class="muted">dismiss: ${esc(i.dismissLabel ?? 'unknown')}</span>`,
  );
  const unvisitedItems = unvisited.slice(0, 40).map(
    (u) => `<a href="#" data-goto="ghost|${esc(u.route)}">${esc(u.route)}</a>
              <span class="muted">from ${u.from.length}</span>`,
  );

  return `
    <h2>${esc(map.origin)}</h2>
    <div class="pill-row">
      <span class="pill">${pageCount} pages</span>
      <span class="pill">${overlayCount} overlays</span>
      <span class="pill">${Object.keys(map.edges).length} links</span>
      <span class="pill">${Object.keys(map.elements).length} elements</span>
    </div>

    <h4>Coverage</h4>
    <div class="meter"><i style="width:${percent}%"></i></div>
    <div>
      ${coverage.resolved}/${coverage.total} elements covered (${percent}%)
      &middot; ${coverage.unseen} not clicked &middot; ${coverage.ignored} ignored
    </div>
    <p class="muted">
      Click a card to see its screenshot, URL, click path and selectors.
      Exported ${esc(data.exportedAt)}.
    </p>

    <h4>Legend</h4>
    <div class="legend">
      <span><i style="background:#16a34a"></i>fully covered</span>
      <span><i style="background:#d97706"></i>partly covered</span>
      <span><i style="background:#dc2626"></i>nothing clicked</span>
      <span><i style="background:#9ca3af"></i>no elements / unvisited</span>
    </div>
    <div class="legend">
      <span>${lineSample('#64748b', '')}spanning tree</span>
      <span>${lineSample('#2563eb', '5 4')}cross-link</span>
      <span>${lineSample('#ea580c', '2 3')}back-link</span>
    </div>

    <h4>Interrupts kept out of the structure (${interrupts.length})</h4>
    <ul>${listItems(interruptItems)}</ul>

    <h4>Linked but never visited (${unvisited.length})</h4>
    <ul>${listItems(unvisitedItems)}</ul>`;
}

function lineSample(color: string, dash: string): string {
  const dashAttr = dash ? `stroke-dasharray="${dash}"` : '';
  return `<svg width="34" height="8"><path d="M0,4 H34" stroke="${color}" stroke-width="2" ${dashAttr}/></svg>`;
}

// ---------------------------------------------------------------- ghost (linked but never visited)

function ghostDetail(route: string): string {
  const target = unvisitedTargets(map).find((t) => t.route === route);
  const sources = target
    ? target.from.map((f) => `${nodeLink(f.nodeId)} &rarr; &ldquo;${esc(f.label)}&rdquo;`)
    : [];

  return `
    <h2>${esc(route)}</h2>
    <p class="muted">
      Linked from the UI but never visited. Open it while recording to fill this gap.
    </p>
    ${target ? `<p><a href="${esc(target.url)}" target="_blank" rel="noopener">${esc(target.url)}</a></p>` : ''}
    <h4>Linked from</h4>
    <ul>${listItems(sources)}</ul>`;
}

// ---------------------------------------------------------------- real nodes

function reachSteps(node: MapNode): string {
  const steps = paths[node.id];
  if (!steps) return '<div class="muted">No recorded click path from the start page yet.</div>';
  if (steps.length === 0) return '<div class="muted">This is the start page.</div>';

  const items = steps.map(
    (step) => `click &ldquo;${esc(step.label)}&rdquo; &rarr; ${nodeLink(step.to)}
               <span class="muted">(${esc(step.outcome)})</span>`,
  );
  return `<ol class="steps"><li>${nodeLink(map.rootId ?? '')} (start)</li>${items
    .map((html) => `<li>${html}</li>`)
    .join('')}</ol>`;
}

function elementRow(element: MapElement): string {
  const { status, inherited } = elementStatus(element, index);
  const targets = (index.edgesByElement.get(element.id) ?? []).map((e) => labelFor(e.to));
  const selector = element.selectors.find((s) => s.type !== 'text') ?? element.selectors[0];
  const href = element.href ? ` \u2192 ${esc(shortPath(element.href))}` : '';

  return `
    <tr>
      <td>
        <b>${esc(truncate(element.label || '(no label)', 40))}</b><br>
        <span class="muted">${esc(element.ionType ?? element.tag)}${href}</span>
      </td>
      <td>
        ${statusPill(status)}${inherited ? '<span class="muted"> shared</span>' : ''}
        ${targets.length ? `<br><span class="muted">&rarr; ${esc(targets.join(', '))}</span>` : ''}
      </td>
      <td><code>${esc(selector?.value ?? '')}</code></td>
    </tr>`;
}

function nodeDetail(node: MapNode): string {
  const coverage = nodeCoverage(map, node.id, index);
  const elements = Object.values(map.elements).filter((e) => e.nodeId === node.id);
  const incoming = Object.values(map.edges).filter((e) => e.to === node.id);
  const outgoing = Object.values(map.edges).filter((e) => e.from === node.id);
  const overlays = Object.values(map.nodes).filter((n) => n.parentId === node.id);
  const shot = data.shots[node.id];
  const labelOf = (elementId: string) => esc(map.elements[elementId]?.label ?? '');

  const where =
    node.kind === 'overlay'
      ? `${esc(node.overlayTag ?? 'overlay')} on ${nodeLink(node.parentId ?? '')}`
      : `<a href="${esc(node.url)}" target="_blank" rel="noopener">${esc(node.url)}</a>`;

  const incomingItems = incoming.map(
    (e) => `${nodeLink(e.from)} via &ldquo;${labelOf(e.elementId)}&rdquo;
            <span class="muted">x${e.hits}</span>`,
  );
  const outgoingItems = outgoing.map(
    (e) => `&ldquo;${labelOf(e.elementId)}&rdquo; &rarr; ${nodeLink(e.to)}
            <span class="muted">x${e.hits}</span>`,
  );

  return `
    <h2>${esc(node.name || node.title || nodeLabel(node))}</h2>
    <div class="muted">${where}</div>
    <div class="pill-row">
      ${node.auth ? '<span class="pill">login page</span>' : ''}
      ${node.requiresAuth ? '<span class="pill">requires auth</span>' : ''}
      <span class="pill">${node.visits} visit(s)</span>
      <span class="pill ${coverage.unseen ? 's-unseen' : 's-covered'}">
        ${coverage.resolved}/${coverage.total} covered
      </span>
    </div>

    ${shot ? `<img class="screenshot" src="${shot}" alt="">` : '<div class="muted">No screenshot captured.</div>'}
    ${node.notes ? `<h4>Notes</h4><p>${esc(node.notes)}</p>` : ''}

    <h4>How to reach it</h4>
    ${reachSteps(node)}

    ${
      overlays.length
        ? `<h4>Overlays opened here</h4><ul>${listItems(overlays.map((o) => nodeLink(o.id)))}</ul>`
        : ''
    }

    <h4>Incoming links (${incoming.length})</h4>
    <ul>${listItems(incomingItems)}</ul>

    <h4>Outgoing links (${outgoing.length})</h4>
    <ul>${listItems(outgoingItems)}</ul>

    <h4>Elements (${elements.length})</h4>
    <table class="elements">
      <thead><tr><th>Element</th><th>Status</th><th>Selector</th></tr></thead>
      <tbody>${elements.map(elementRow).join('')}</tbody>
    </table>`;
}

// ---------------------------------------------------------------- entry point

export function renderDetail() {
  const selected = ui.selected;
  const node = selected ? map.nodes[selected] : undefined;

  if (node) detailEl().innerHTML = nodeDetail(node);
  else if (selected?.startsWith('ghost|')) detailEl().innerHTML = ghostDetail(selected.slice(6));
  else detailEl().innerHTML = overview();
}
