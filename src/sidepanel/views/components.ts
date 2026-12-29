/** "Components" tab: names in use, the design-system list, and the catalog grouped by design-system component. */
import { buildCatalog, mappingFor, nameSummaries, designSystemIdOf } from '../../shared/sitemap';
import type { DesignSystemComponent } from '../../shared/types';
import { esc } from '../html';
import { isOpen } from '../store';
import type { ViewContext } from './context';

function dsOptions(
  list: DesignSystemComponent[],
  selected: string | null | undefined,
  blank: string,
): string {
  const options = list
    .map((c) => {
      const label = c.category ? `${c.category} / ${c.name}` : c.name;
      return `<option value="${esc(c.id)}" ${c.id === selected ? 'selected' : ''}>${esc(label)}</option>`;
    })
    .join('');
  return `<option value="">${esc(blank)}</option>${options}`;
}

// ---------------------------------------------------------------- design-system list

function designSystemBox({ state }: ViewContext): string {
  const count = state.designSystem.length;
  const summary = count
    ? `${count} components loaded <button class="small danger" data-act="ds-clear">Remove list</button>`
    : 'No list loaded yet. Names can be mapped once you load one.';

  return `
    <div class="panel-box">
      <h3>Design-system list</h3>
      <div>${summary}</div>
      <div class="field">
        <label>Load a list (JSON or CSV: name, category, description)</label>
        <input type="file" accept=".json,.csv,application/json,text/csv" data-field="ds-import">
      </div>
    </div>`;
}

// ---------------------------------------------------------------- names

function namesSection(ctx: ViewContext): string {
  const { map, state } = ctx;
  const names = nameSummaries(map);
  if (!names.length) return '<div class="hint">No components named yet.</div>';

  const rows = names
    .map((entry) => {
      const mapped = mappingFor(map, entry.name);
      const thumb = entry.shot
        ? `<img class="thumb" data-shot="${esc(entry.shot)}" alt="">`
        : '<span class="thumb empty"></span>';
      const select = state.designSystem.length
        ? `<select data-map-name="${esc(entry.name)}">${dsOptions(state.designSystem, mapped, 'Not mapped')}</select>`
        : '';
      return `
        <div class="item comp">
          ${thumb}
          <div class="grow stack">
            <input type="text" data-rename-name="${esc(entry.name)}" value="${esc(entry.name)}" title="Rename everywhere">
            <div class="muted small">${entry.count} on ${entry.pages} page${entry.pages === 1 ? '' : 's'}</div>
            ${entry.variants.length ? `<div class="muted small">Variants: ${entry.variants.map(esc).join(', ')}</div>` : ''}
            ${select}
          </div>
        </div>`;
    })
    .join('');

  return `<div class="list">${rows}</div>`;
}

// ---------------------------------------------------------------- catalog

function catalogSection(ctx: ViewContext): string {
  const { map, state } = ctx;
  const catalog = buildCatalog(map, state.designSystem);
  if (!catalog.groups.length) return '<div class="muted">Nothing to show yet.</div>';

  const groups = catalog.groups
    .map((group) => {
      const items = group.instances
        .map((instance) => {
          const component = map.components[instance.componentId];
          const thumb = instance.shot
            ? `<img class="thumb" data-shot="${esc(instance.shot)}" alt="">`
            : '<span class="thumb empty"></span>';
          const override = state.designSystem.length
            ? `<select data-override="${esc(instance.componentId)}" title="Use a different design-system component for this one">
                 ${dsOptions(
                   state.designSystem,
                   component.designSystemId === undefined
                     ? undefined
                     : designSystemIdOf(map, component),
                   'Same as its name',
                 )}
               </select>`
            : '';
          return `
            <div class="item comp" data-highlight="${esc(instance.componentId)}">
              ${thumb}
              <div class="grow stack">
                <b>${esc(instance.name)}</b>${instance.variant ? ` <span class="pill">${esc(instance.variant)}</span>` : ''}${instance.container ? ' <span class="pill">container</span>' : ''}
                <span class="muted small">${esc(instance.pagePath.join(' / '))}</span>
                ${override}
              </div>
            </div>`;
        })
        .join('');
      const category = group.category ? `<span class="muted"> ${esc(group.category)}</span>` : '';
      return `
        <details data-section="group-${esc(group.designSystemId ?? 'none')}" ${isOpen('group-' + (group.designSystemId ?? 'none'))}>
          <summary>${esc(group.name)}${category} (${group.instances.length})</summary>
          <div class="list">${items}</div>
        </details>`;
    })
    .join('');

  const unused = catalog.unused.length
    ? `<div class="muted small">Not used yet: ${catalog.unused.map((c) => esc(c.name)).join(', ')}</div>`
    : '';
  return groups + unused;
}

export function componentsView(ctx: ViewContext): string {
  return `
    ${designSystemBox(ctx)}
    <h3>Names</h3>
    ${namesSection(ctx)}
    <h3>Catalog</h3>
    ${catalogSection(ctx)}`;
}
