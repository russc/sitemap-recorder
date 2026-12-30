/** The full-size view of one picture, with the marks that were on the page. */
import { KINDS } from '../shared/kinds';
import { kindIconSvg } from '../shared/kinds';
import type { NodeJson } from '../shared/export';
import { PLATFORM_LABEL, Platform } from '../shared/canvas';
import { componentTitle } from '../shared/types';
import type { ViewerCard, ViewerVersion } from './data';
import { el, hostOf, svgIcon } from './dom';

const countMarks = (marks: NodeJson[]): number =>
  marks.reduce((n, m) => n + 1 + countMarks(m.children), 0);

function markList(marks: NodeJson[]): HTMLElement {
  const list = el('ul', { class: 'marks' });
  for (const mark of marks) {
    const info = KINDS[mark.kind];
    const row = el(
      'li',
      {},
      el(
        'div',
        { class: 'mark', style: `--kind: ${info.color}` },
        svgIcon(kindIconSvg(mark.kind, 14, info.color)),
        el('span', {}, componentTitle(mark)),
      ),
      mark.children.length ? markList(mark.children) : null,
    );
    list.append(row);
  }
  return list;
}

export function openLightbox(
  card: ViewerCard,
  platform: Platform,
  version: ViewerVersion,
  place?: string,
) {
  const previouslyFocused = document.activeElement as HTMLElement | null;

  const close = () => {
    box.remove();
    window.removeEventListener('keydown', onKey, true);
    previouslyFocused?.focus?.();
  };
  const onKey = (event: KeyboardEvent) => {
    if (event.key === 'Escape') {
      event.stopPropagation();
      close();
    }
  };

  const closeButton = el('button', { class: 'close', type: 'button', 'aria-label': 'Close' }, '×');
  closeButton.addEventListener('click', close);

  const picture = el('img', {
    src: version.image,
    alt: `${card.title} (${PLATFORM_LABEL[platform]})`,
    // the page's own CSS width, so the marks are as legible as on the page
    style: `width: ${version.width}px`,
  });

  const link = el(
    'a',
    { href: version.url, target: '_blank', rel: 'noopener noreferrer' },
    hostOf(version.url),
  );
  const total = countMarks(version.marks);

  const box = el(
    'div',
    { class: 'lightbox', role: 'dialog', 'aria-modal': 'true', 'aria-label': card.title },
    el('div', { class: 'lb-scroll' }, picture),
    el(
      'aside',
      { class: 'lb-side' },
      closeButton,
      el('h2', {}, card.title),
      el('p', { class: 'meta' }, `${PLATFORM_LABEL[platform]} · `, link),
      place
        ? el(
            'p',
            { class: 'place' },
            `In the ${PLATFORM_LABEL[platform].toLowerCase()} navigation: ${place}`,
          )
        : null,
      el('p', { class: 'meta' }, version.title || version.url),
      el('p', { class: 'meta' }, `Captured ${new Date(version.capturedAt).toLocaleString()}`),
      el('h3', {}, `Marks (${total})`),
      total
        ? markList(version.marks)
        : el('p', { class: 'meta' }, 'Nothing was marked on this page.'),
    ),
  );
  box.addEventListener('pointerdown', (event) => event.stopPropagation());
  box.addEventListener('click', (event) => {
    if (event.target === box) close();
  });
  window.addEventListener('keydown', onKey, true);
  document.body.append(box);
  closeButton.focus();
}
