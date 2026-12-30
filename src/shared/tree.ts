/** The tree the viewer draws: pages (and overlays) with their components below them. */
import { componentTitle, type DesignSystemComponent, type SiteMap } from './types';
import { childPages, ComponentTreeNode, componentTree, designSystemIdOf } from './sitemap';

export type TreeKind = 'root' | 'page' | 'overlay' | 'component';

export interface TreeNode {
  /** page id, component id, or "root" for the virtual top node */
  id: string;
  kind: TreeKind;
  label: string;
  /** second line on the card: the route of a page, the design-system name of a component */
  sub: string;
  children: TreeNode[];
}

export interface TreeOptions {
  /** include the components picked on each page */
  components: boolean;
  /** include overlays (modals, drawers...) */
  overlays: boolean;
}

export const ROOT_ID = 'root';

function componentNode(
  map: SiteMap,
  designSystem: Map<string, DesignSystemComponent>,
  node: ComponentTreeNode,
): TreeNode {
  const component = node.component;
  const dsId = designSystemIdOf(map, component);
  const mapped = dsId ? designSystem.get(dsId)?.name : undefined;
  return {
    id: component.id,
    kind: 'component',
    label: component.variant
      ? `${componentTitle(component)} (${component.variant})`
      : componentTitle(component),
    sub: mapped ?? `<${component.tag}>`,
    children: node.children.map((child) => componentNode(map, designSystem, child)),
  };
}

function pageNode(
  map: SiteMap,
  designSystem: Map<string, DesignSystemComponent>,
  pageId: string,
  options: TreeOptions,
): TreeNode {
  const page = map.pages[pageId];
  const pages = childPages(map, pageId)
    .filter((child) => options.overlays || child.kind !== 'overlay')
    .map((child) => pageNode(map, designSystem, child.id, options));
  const components = options.components
    ? componentTree(map, pageId).map((node) => componentNode(map, designSystem, node))
    : [];

  return {
    id: page.id,
    kind: page.kind,
    label: page.name,
    sub: page.kind === 'overlay' ? 'overlay' : page.route,
    // components first: they belong to the page itself, sub-pages are further navigation
    children: [...components, ...pages],
  };
}

/** One page at the top is the root itself; several get a virtual "site" node above them. */
export function buildTree(
  map: SiteMap,
  designSystem: DesignSystemComponent[],
  options: TreeOptions,
): TreeNode {
  const byId = new Map(designSystem.map((c) => [c.id, c]));
  const tops = childPages(map, undefined).map((page) => pageNode(map, byId, page.id, options));
  if (tops.length === 1) return tops[0];

  let host = map.origin;
  try {
    host = new URL(map.origin).host;
  } catch {
    // keep the origin string
  }
  return { id: ROOT_ID, kind: 'root', label: host, sub: '', children: tops };
}
