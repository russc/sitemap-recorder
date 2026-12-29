/**
 * The automation-friendly export. It is a superset of the stored map (pages, components,
 * mappings, learned examples), so it can be imported again, plus derived data that scripts
 * need: the nested tree, paths, screenshot file names and the design-system catalog.
 */
import { buildCatalog } from './map/catalog';
import { childPages, pathTo } from './map/basics';
import { ComponentTreeNode, componentTree, componentsOfPage } from './map/components';
import { designSystemIdOf } from './map/mappings';
import { DesignSystemComponent, SCHEMA_VERSION, SHADOW_SEP, SiteMap } from './types';

/** Screenshot file names inside the zip, keyed by page or component id. */
export type ShotFiles = Record<string, string>;

export interface ViewerData {
  map: SiteMap;
  designSystem: DesignSystemComponent[];
  /** page or component id -> data URL thumbnail */
  shots: Record<string, string>;
  exportedAt: string;
}

export function buildExportJson(
  map: SiteMap,
  designSystem: DesignSystemComponent[],
  files: ShotFiles = {},
) {
  const dsById = new Map(designSystem.map((c) => [c.id, c]));
  const dsRef = (id: string | null) => {
    const ds = id ? dsById.get(id) : undefined;
    return ds ? { id: ds.id, name: ds.name, category: ds.category } : null;
  };

  const pages: Record<string, unknown> = {};
  for (const page of Object.values(map.pages)) {
    pages[page.id] = {
      ...page,
      path: pathTo(map, page.id).map((p) => p.name),
      screenshot: files[page.id],
      componentIds: componentsOfPage(map, page.id).map((c) => c.id),
    };
  }

  const components: Record<string, unknown> = {};
  for (const component of Object.values(map.components)) {
    components[component.id] = {
      ...component,
      page: map.pages[component.pageId]?.name,
      screenshot: files[component.id],
      designSystem: dsRef(designSystemIdOf(map, component)),
    };
  }

  const componentJson = (node: ComponentTreeNode): unknown => ({
    id: node.component.id,
    name: node.component.name,
    variant: node.component.variant,
    container: node.component.container ?? false,
    tag: node.component.tag,
    properties: node.component.properties,
    selectors: node.component.selectors,
    designSystem: dsRef(designSystemIdOf(map, node.component)),
    screenshot: files[node.component.id],
    children: node.children.map(componentJson),
  });

  const pageJson = (id: string): unknown => {
    const page = map.pages[id];
    return {
      id,
      kind: page.kind,
      name: page.name,
      route: page.route,
      url: page.url,
      requiresAuth: page.requiresAuth,
      screenshot: files[id],
      components: componentTree(map, id).map(componentJson),
      children: childPages(map, id).map((child) => pageJson(child.id)),
    };
  };

  const catalog = buildCatalog(map, designSystem);
  const mapped = Object.values(map.components).filter((c) => designSystemIdOf(map, c)).length;

  return {
    schemaVersion: SCHEMA_VERSION,
    kind: 'sitemap-recorder-export',
    exportedAt: new Date().toISOString(),
    origin: map.origin,
    rootId: map.rootId,
    shadowSeparator: SHADOW_SEP,
    notes: [
      "Selectors of type css/id/testid/href may contain ' >>> ' between shadow-DOM boundaries; Playwright's css engine pierces open shadow roots, so replace ' >>> ' with a space.",
      "Selectors of type text use Playwright's :has-text() syntax.",
      "A component's `properties` are its labelled parts. `path` lists child indexes from the component's own element, e.g. [0, 2] is the third child of the first child. For an element with a shadow root, the shadow root's children come first, followed by its light-DOM children.",
      '`tree` is the page hierarchy as you arranged it; each page lists its components and each component its children.',
      'Pages with requiresAuth need a logged-in session. Overlays are opened from their parent page.',
    ],
    rules: map.rules,
    summary: {
      pages: Object.keys(map.pages).length,
      components: Object.keys(map.components).length,
      mappedComponents: mapped,
      unmappedComponents: Object.keys(map.components).length - mapped,
    },
    tree: childPages(map, undefined).map((page) => pageJson(page.id)),
    pages,
    components,
    mappings: map.mappings,
    designSystem,
    catalog: catalog.groups.map((group) => ({
      designSystemId: group.designSystemId,
      name: group.name,
      category: group.category,
      names: group.names,
      instances: group.instances.map((i) => ({
        componentId: i.componentId,
        name: i.name,
        variant: i.variant,
        pageId: i.pageId,
        screenshot: files[i.componentId],
      })),
    })),
    learned: map.learned,
    createdAt: map.createdAt,
    updatedAt: map.updatedAt,
  };
}
