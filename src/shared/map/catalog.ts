/** The component catalog: every instance grouped by the design-system component it maps to. */
import { DesignSystemComponent, SiteMap } from '../types';
import { pathTo } from './basics';
import { designSystemIdOf } from './mappings';

export interface CatalogInstance {
  componentId: string;
  name: string;
  variant?: string;
  container?: boolean;
  pageId: string;
  pageName: string;
  /** names of the pages from the top down, for context */
  pagePath: string[];
  shot?: string;
  clipped?: boolean;
}

export interface CatalogGroup {
  /** design-system id, or null for instances without a mapping */
  designSystemId: string | null;
  name: string;
  category?: string;
  instances: CatalogInstance[];
  /** the distinct names used for these instances */
  names: string[];
}

export interface Catalog {
  groups: CatalogGroup[];
  /** design-system components nothing was mapped to yet */
  unused: DesignSystemComponent[];
}

export function buildCatalog(map: SiteMap, designSystem: DesignSystemComponent[]): Catalog {
  const byDs = new Map(designSystem.map((c) => [c.id, c]));
  const groups = new Map<string | null, CatalogGroup>();

  const groupFor = (id: string | null): CatalogGroup => {
    const key = id && byDs.has(id) ? id : null;
    let group = groups.get(key);
    if (!group) {
      const ds = key ? byDs.get(key) : undefined;
      group = {
        designSystemId: key,
        name: ds?.name ?? 'Unmapped',
        category: ds?.category,
        instances: [],
        names: [],
      };
      groups.set(key, group);
    }
    return group;
  };

  for (const component of Object.values(map.components).sort((a, b) => a.createdAt - b.createdAt)) {
    const group = groupFor(designSystemIdOf(map, component));
    const page = map.pages[component.pageId];
    group.instances.push({
      componentId: component.id,
      name: component.name,
      variant: component.variant,
      container: component.container,
      pageId: component.pageId,
      pageName: page?.name ?? component.pageId,
      pagePath: pathTo(map, component.pageId).map((p) => p.name),
      shot: component.shot,
      clipped: component.clipped,
    });
    if (!group.names.includes(component.name)) group.names.push(component.name);
  }

  const ordered = [...groups.values()].sort((a, b) => {
    if (a.designSystemId === null) return 1;
    if (b.designSystemId === null) return -1;
    return (a.category ?? '').localeCompare(b.category ?? '') || a.name.localeCompare(b.name);
  });
  const used = new Set(ordered.map((g) => g.designSystemId));
  return { groups: ordered, unused: designSystem.filter((c) => !used.has(c.id)) };
}
