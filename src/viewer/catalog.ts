/** Catalog view: every component grouped by the design-system component it maps to. */
import { componentTitle } from '../shared/types';
import { catalog, data, map, searchMatches, ui } from './state';
import { esc, truncate } from './util';

const catalogEl = () => document.getElementById('catalog')!;

function instanceCard(
  instance: (typeof catalog.groups)[number]['instances'][number],
  matches: Set<string> | null,
) {
  const shot = data.shots[instance.componentId];
  const classes = ['tile'];
  if (ui.selected === instance.componentId) classes.push('sel');
  if (matches && !matches.has(instance.componentId)) classes.push('dim');

  return `
    <figure class="${classes.join(' ')}" data-id="${esc(instance.componentId)}">
      ${shot ? `<img src="${shot}" alt="">` : '<div class="noshot-tile">no screenshot</div>'}
      <figcaption>
        <b>${esc(truncate(componentTitle(instance), 36))}</b>
        ${instance.variant ? `<span class="pill">${esc(truncate(instance.variant, 20))}</span>` : ''}
        <span class="muted">${esc(truncate(instance.pagePath.join(' / '), 36))}</span>
      </figcaption>
    </figure>`;
}

export function renderCatalog() {
  const matches = searchMatches();
  if (!catalog.groups.length) {
    catalogEl().innerHTML = '<p class="muted pad">No components were picked yet.</p>';
    return;
  }

  const groups = catalog.groups
    .map((group) => {
      const names =
        group.names.length > 1
          ? `<span class="muted"> as ${esc(group.names.join(', '))}</span>`
          : '';
      const category = group.category ? `<span class="pill">${esc(group.category)}</span>` : '';
      return `
        <section>
          <h3>${esc(group.name)} ${category} <span class="muted">${group.instances.length}</span>${names}</h3>
          <div class="tiles">${group.instances.map((i) => instanceCard(i, matches)).join('')}</div>
        </section>`;
    })
    .join('');

  const unused = catalog.unused.length
    ? `<p class="muted pad">Design-system components not used yet: ${catalog.unused.map((c) => esc(c.name)).join(', ')}</p>`
    : '';
  const total = Object.keys(map.components).length;
  catalogEl().innerHTML = `<p class="muted pad">${total} components on ${Object.keys(map.pages).length} pages</p>${groups}${unused}`;
}
