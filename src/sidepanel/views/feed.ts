/** Live feed: what each click added (new page / new link) or confirmed (known). */
import { isOpen } from '../store';
import { esc } from '../html';
import type { ViewContext } from './context';

export function feedView({ state }: ViewContext): string {
  const items = state.feed
    .map((change) => {
      // kinds starting with "new" (newPage, newEdge...) are highlighted
      const cssClass = change.kind.startsWith('new') ? 'new' : change.kind;
      const time = new Date(change.ts).toLocaleTimeString();
      return `<li class="${cssClass}"><span class="muted">${time}</span> ${esc(change.text)}</li>`;
    })
    .join('');

  const empty =
    '<li class="muted">Nothing yet. Clicks that add something new show up here; ' +
    'known pages and links are only counted.</li>';

  return `
    <details data-section="feed" ${isOpen('feed')}>
      <summary>Live feed</summary>
      <ul class="feed">${items || empty}</ul>
    </details>`;
}
