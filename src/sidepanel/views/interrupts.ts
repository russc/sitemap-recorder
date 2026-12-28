/** Interrupts (cookie banners, login walls, ...): kept out of the page structure. */
import { isOpen } from '../store';
import { esc } from '../html';
import type { ViewContext } from './context';

export function interruptsView({ map }: ViewContext): string {
  const interrupts = Object.values(map.interrupts);

  const rows = interrupts.map(
    (interrupt) => `
      <div class="item">
        <div class="grow" title="${esc(interrupt.root[0]?.value ?? '')}">
          <b>${esc(interrupt.label)}</b>
          <span class="muted">
            dismiss: ${esc(interrupt.dismissLabel ?? 'not learned yet - click its button once')}
          </span>
        </div>
        <span class="pill">${esc(interrupt.type)}</span>
        <span class="pill">${esc(interrupt.source)}</span>
        <button class="small danger" data-act="int-delete" data-id="${esc(interrupt.id)}">&times;</button>
      </div>`,
  );

  return `
    <details data-section="interrupts" ${isOpen('interrupts')}>
      <summary>Interrupts (${interrupts.length})</summary>
      <div class="muted">
        GDPR banners, login walls etc. are kept out of the structure.
        Alt+click an element on the page (heatmap on) to tag one.
      </div>
      <div class="list">${rows.join('') || '<div class="muted">None detected.</div>'}</div>
    </details>`;
}
