/** The right-hand panel: site overview, or details of the selected page, overlay or component. */
import { ComponentTreeNode, componentTree, pathTo, childPages } from '../shared/sitemap';
import type { ComponentInstance, ComponentProperty, PageNode } from '../shared/types';
import { catalog, data, designSystem, designSystemNameOf, labelFor, map, ui } from './state';
import { esc, truncate } from './util';

const detailEl = () => document.getElementById('detail')!;

/** A link that selects another page or component when clicked (handled in index.ts via data-goto). */
function link(id: string): string {
  return `<a href="#" data-goto="${esc(id)}">${esc(labelFor(id))}</a>`;
}

function listItems(items: string[], emptyText = 'none'): string {
  if (items.length === 0) return `<li class="muted">${emptyText}</li>`;
  return items.map((html) => `<li>${html}</li>`).join('');
}

function shotImage(id: string, note = 'No screenshot captured.'): string {
  const shot = data.shots[id];
  return shot
    ? `<img class="screenshot" src="${shot}" alt="">`
    : `<div class="muted">${note}</div>`;
}

// ---------------------------------------------------------------- overview (nothing selected)

function overview(): string {
  const pages = Object.values(map.pages);
  const overlays = pages.filter((p) => p.kind === 'overlay').length;
  const components = Object.keys(map.components).length;
  const unmapped = catalog.groups.find((g) => g.designSystemId === null)?.instances.length ?? 0;
  const groups = catalog.groups.filter((g) => g.designSystemId !== null);

  const groupItems = groups.map(
    (g) => `<b>${esc(g.name)}</b> <span class="muted">${g.instances.length}</span>`,
  );
  const mappingNote = designSystem.length
    ? `${components - unmapped} of ${components} components are mapped to the design system.`
    : 'No design-system list was loaded when this was exported.';

  return `
    <h2>${esc(map.origin)}</h2>
    <div class="pill-row">
      <span class="pill">${pages.length - overlays} pages</span>
      <span class="pill">${overlays} ${overlays === 1 ? 'overlay' : 'overlays'}</span>
      <span class="pill">${components} components</span>
    </div>
    <p class="muted">
      Click a card to see its screenshot, URL and selectors. Exported ${esc(data.exportedAt)}.
    </p>

    <h4>Design system</h4>
    <p>${mappingNote}</p>
    <ul>${listItems(groupItems, 'nothing mapped yet')}</ul>

    <h4>Legend</h4>
    <div class="legend">
      <span><i style="background:#64748b"></i>page</span>
      <span><i style="background:#9333ea"></i>overlay</span>
      <span><i style="background:#16a34a"></i>component (mapped)</span>
      <span><i style="background:#d97706"></i>component (not mapped)</span>
      <span><i style="background:#2563eb"></i>component</span>
    </div>`;
}

// ---------------------------------------------------------------- pages

function componentList(nodes: ComponentTreeNode[]): string {
  if (!nodes.length) return '';
  const items = nodes.map((node) => {
    const ds = designSystemNameOf(node.component.id);
    const dsText = ds ? ` <span class="muted">&rarr; ${esc(ds)}</span>` : '';
    return `<li>${link(node.component.id)}${dsText}${componentList(node.children)}</li>`;
  });
  return `<ul>${items.join('')}</ul>`;
}

function pageDetail(page: PageNode): string {
  const trail = pathTo(map, page.id)
    .map((p) => (p.id === page.id ? esc(p.name) : link(p.id)))
    .join(' / ');
  const tree = componentTree(map, page.id);
  const subPages = childPages(map, page.id).map((child) => link(child.id));
  const count = Object.values(map.components).filter((c) => c.pageId === page.id).length;

  return `
    <h2>${esc(page.name)}</h2>
    <div class="muted">${trail}</div>
    <div class="muted"><a href="${esc(page.url)}" target="_blank" rel="noopener">${esc(page.url)}</a></div>
    <div class="pill-row">
      ${page.kind === 'overlay' ? '<span class="pill">overlay</span>' : ''}
      ${page.requiresAuth ? '<span class="pill">requires login</span>' : ''}
      <span class="pill">${esc(page.route)}</span>
    </div>
    ${shotImage(page.id)}
    ${page.notes ? `<h4>Notes</h4><p>${esc(page.notes)}</p>` : ''}

    <h4>Components (${count})</h4>
    ${componentList(tree) || '<p class="muted">none picked</p>'}

    <h4>Pages below this one (${subPages.length})</h4>
    <ul>${listItems(subPages)}</ul>`;
}

// ---------------------------------------------------------------- components

function selectorRow(selector: ComponentInstance['selectors'][number]): string {
  return `<tr><td>${esc(selector.type)}</td><td><code>${esc(selector.value)}</code></td></tr>`;
}

function propertyRow(property: ComponentProperty): string {
  const text = property.text ? truncate(property.text, 60) : '';
  return `
    <tr>
      <td>${esc(property.name)}</td>
      <td>${esc(property.type)}</td>
      <td><code>&lt;${esc(property.tag)}&gt;</code> ${esc(text)}</td>
    </tr>`;
}

function propertiesTable(component: ComponentInstance): string {
  const properties = component.properties ?? [];
  if (!properties.length) return '';
  return `
    <h4>Properties (${properties.length})</h4>
    <table class="elements">
      <thead><tr><th>Name</th><th>Type</th><th>Element</th></tr></thead>
      <tbody>${properties.map(propertyRow).join('')}</tbody>
    </table>`;
}

function componentDetail(component: ComponentInstance): string {
  const ds = designSystemNameOf(component.id);
  const parent = component.parentId ? link(component.parentId) : '';
  const children = Object.values(map.components)
    .filter((c) => c.parentId === component.id)
    .map((c) => link(c.id));

  return `
    <h2>${esc(component.name)}${component.variant ? ` <span class="muted">(${esc(component.variant)})</span>` : ''}</h2>
    <div class="muted">on ${link(component.pageId)}${parent ? ` inside ${parent}` : ''}</div>
    <div class="pill-row">
      <span class="pill">&lt;${esc(component.tag)}&gt;</span>
      ${ds ? `<span class="pill s-covered">${esc(ds)}</span>` : '<span class="pill">not mapped</span>'}
      ${component.variant ? `<span class="pill">variant: ${esc(component.variant)}</span>` : ''}
      ${component.container ? '<span class="pill">container</span>' : ''}
      ${component.stale ? '<span class="pill s-unseen">not found on the page</span>' : ''}
      ${component.clipped ? '<span class="pill">screenshot cut off</span>' : ''}
    </div>
    ${shotImage(component.id)}
    ${component.text ? `<h4>Text</h4><p>${esc(truncate(component.text, 160))}</p>` : ''}

    ${propertiesTable(component)}
    ${children.length ? `<h4>Contains</h4><ul>${listItems(children)}</ul>` : ''}

    <h4>Selectors</h4>
    <table class="elements"><tbody>${component.selectors.map(selectorRow).join('')}</tbody></table>`;
}

// ---------------------------------------------------------------- entry point

export function renderDetail() {
  const selected = ui.selected;
  const page = selected ? map.pages[selected] : undefined;
  const component = selected ? map.components[selected] : undefined;

  if (page) detailEl().innerHTML = pageDetail(page);
  else if (component) detailEl().innerHTML = componentDetail(component);
  else detailEl().innerHTML = overview();
}
