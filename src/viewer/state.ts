/**
 * Shared, mutable viewer state: the exported data, derived lists, and the
 * current UI options. Every module reads from here; `redraw` is wired up in index.ts.
 */
import type { ViewerData } from '../shared/export';
import { buildCatalog, designSystemIdOf } from '../shared/sitemap';

function loadData(): ViewerData {
  const el = document.getElementById('sitemap-data');
  if (!el?.textContent) throw new Error('Missing #sitemap-data element');
  return JSON.parse(el.textContent) as ViewerData;
}

export const data = loadData();
export const map = data.map;
export const designSystem = data.designSystem ?? [];
export const catalog = buildCatalog(map, designSystem);

export type LayoutKind = 'horizontal' | 'radial';
export type ViewKind = 'mindmap' | 'catalog';

export const options = {
  view: 'mindmap' as ViewKind,
  layout: 'horizontal' as LayoutKind,
  showOverlays: true,
  showComponents: true,
};

/** Tree node ids whose children are currently hidden. */
export const collapsed = new Set<string>();

export const ui = {
  /** id of the selected page or component, if any */
  selected: null as string | null,
  /** current search text */
  query: '',
};

/** Name of the page or component with this id. */
export function labelFor(id: string): string {
  return map.pages[id]?.name ?? map.components[id]?.name ?? id;
}

export function designSystemNameOf(componentId: string): string | undefined {
  const component = map.components[componentId];
  const id = component ? designSystemIdOf(map, component) : null;
  return designSystem.find((c) => c.id === id)?.name;
}

/** Ids of pages and components matching the current search, or null when there is no search. */
export function searchMatches(): Set<string> | null {
  const query = ui.query.trim().toLowerCase();
  if (!query) return null;

  const matches = new Set<string>();
  for (const page of Object.values(map.pages)) {
    const haystack = [page.name, page.title, page.url, page.notes ?? ''];
    if (haystack.some((text) => text.toLowerCase().includes(query))) matches.add(page.id);
  }
  for (const component of Object.values(map.components)) {
    const haystack = [
      component.name,
      component.tag,
      component.text ?? '',
      designSystemNameOf(component.id) ?? '',
    ];
    if (haystack.some((text) => text.toLowerCase().includes(query))) matches.add(component.id);
  }
  return matches;
}
