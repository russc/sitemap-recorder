/** "Current view": coverage of the page/overlay in the active tab and its unclicked elements. */
import { isOpen } from '../store';
import { elementStatus, nodeLabel } from '../../shared/sitemap';
import type { MapElement } from '../../shared/types';
import { esc, percentOf, progressBar } from '../html';
import type { ViewContext } from './context';

function pathOf(element: MapElement): string {
  try {
    return element.href ? new URL(element.href).pathname : '';
  } catch {
    return '';
  }
}

/** One row with Ignore / Covered buttons. Also used by other sections. */
export function elementRow(element: MapElement, status: string): string {
  const pill = status === 'unseen' ? 'bad' : 'ok';
  const patchButton = (patch: string, text: string) =>
    `<button class="small" data-act="el-patch" data-id="${esc(element.id)}" data-patch="${patch}">${text}</button>`;

  return `
    <div class="item">
      <div class="grow" title="${esc(element.selectors[0]?.value ?? '')}">
        <b>${esc(element.label || '(no label)')}</b>
        <span class="pill">${esc(element.ionType ?? element.tag)}</span>
        <span class="muted">${esc(pathOf(element))}</span>
      </div>
      <span class="pill ${pill}">${esc(status)}</span>
      ${patchButton('ignored', 'Ignore')}
      ${patchButton('manualCovered', 'Covered')}
    </div>`;
}

function body(ctx: ViewContext): string {
  const { state, index, currentNodeId, currentNode } = ctx;

  if (!state.recording) {
    return '<div class="hint">Recording is paused for this site. Press Start recording, then click around.</div>';
  }
  if (!currentNode || !currentNodeId) {
    return '<div class="hint">Waiting for the page to settle... (reload the tab if this stays empty)</div>';
  }

  const unseen = (index.elementsByNode.get(currentNodeId) ?? [])
    .map((element) => ({ element, status: elementStatus(element, index).status }))
    .filter((entry) => entry.status === 'unseen');
  const coverage = state.coverage;
  const rows = unseen.map((e) => elementRow(e.element, e.status)).join('');

  return `
    <div>
      ${coverage?.covered ?? 0}/${coverage?.total ?? 0} covered &middot; ${unseen.length} not clicked yet
      <button class="small" data-act="rescan">Rescan</button>
    </div>
    ${progressBar(percentOf(coverage?.covered ?? 0, coverage?.total ?? 0))}
    <div class="list">
      ${rows || '<div class="muted">Everything on this view has been covered.</div>'}
    </div>`;
}

export function currentView(ctx: ViewContext): string {
  const title = ctx.currentNode ? ` &mdash; ${esc(nodeLabel(ctx.currentNode))}` : '';
  return `
    <details data-section="current" ${isOpen('current')}>
      <summary>Current view${title}</summary>
      ${body(ctx)}
    </details>`;
}
