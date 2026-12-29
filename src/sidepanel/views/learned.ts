/** "Learned" tab: what the suggestion engine remembers for this site. */
import type { LearnedExample } from '../../shared/types';
import { esc } from '../html';
import type { ViewContext } from './context';

function describe(example: LearnedExample): string {
  const { tag, classes, host } = example.signature;
  const cls = classes
    .slice(0, 3)
    .map((c) => '.' + c)
    .join('');
  return `${tag}${cls}${host ? ' [angular]' : ''} ${example.signature.size}`;
}

function row(example: LearnedExample): string {
  return `
    <div class="item comp">
      <div class="grow stack">
        <b>${esc(example.name)}</b>
        <div class="muted small">${esc(describe(example))}</div>
        <div class="small">
          <span class="pill ok">${example.accepted} accepted</span>
          <span class="pill ${example.rejected ? 'bad' : ''}">${example.rejected} rejected</span>
        </div>
      </div>
      <button class="small danger" data-act="learned-delete" data-id="${esc(example.id)}" title="Forget">&#10005;</button>
    </div>`;
}

export function learnedView({ map, state }: ViewContext): string {
  const examples = [...map.learned].sort(
    (a, b) => a.name.localeCompare(b.name) || b.accepted - a.accepted,
  );
  const scope = state.settings.shareLearning
    ? 'Suggestions also use what was learned on other sites.'
    : 'Suggestions only use what was learned on this site.';

  return `
    <div class="muted">
      Every name you give teaches the recorder what that kind of element looks like.
      Look-alikes are suggested, never saved until you accept them. ${scope}
    </div>
    ${
      examples.length
        ? `<div class="list">${examples.map(row).join('')}</div>`
        : '<div class="hint">Nothing learned yet.</div>'
    }
    <div class="btns">
      <button class="danger" data-act="learned-reset" ${examples.length ? '' : 'disabled'}>Forget everything on this site</button>
    </div>`;
}
