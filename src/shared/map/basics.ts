/** Ids, lookups and small helpers shared by every part of the site-map model. */
import { hash } from '../hash';
import { normalizeUrl } from '../normalize';
import { DEFAULT_RULES, PageNode, SCHEMA_VERSION, SiteMap, nameKey } from '../types';

export function emptyMap(origin: string, now = Date.now()): SiteMap {
  return {
    schemaVersion: SCHEMA_VERSION,
    origin,
    createdAt: now,
    updatedAt: now,
    pages: {},
    components: {},
    mappings: {},
    learned: [],
    rules: { ...DEFAULT_RULES, templates: [], ignoredParams: [] },
  };
}

// ---------------------------------------------------------------- ids

export const pageIdFor = (route: string) => `page|${route}`;
export const overlayIdFor = (pageId: string, name: string) => `overlay|${pageId}|${nameKey(name)}`;
export const componentIdFor = (pageId: string, cssPath: string) => `${pageId}#c${hash(cssPath)}`;

export const routeFor = (map: Pick<SiteMap, 'rules'>, url: string) => normalizeUrl(url, map.rules);

// ---------------------------------------------------------------- tree helpers

/** Direct children of `parentId` (or the top-level pages for `undefined`), in display order. */
export function childPages(map: SiteMap, parentId: string | undefined): PageNode[] {
  return Object.values(map.pages)
    .filter((p) => p.parentId === parentId)
    .sort((a, b) => a.order - b.order || a.createdAt - b.createdAt);
}

export function descendantIds(map: SiteMap, id: string): string[] {
  const out: string[] = [];
  const stack = [id];
  while (stack.length) {
    const current = stack.pop()!;
    for (const child of childPages(map, current)) {
      out.push(child.id);
      stack.push(child.id);
    }
  }
  return out;
}

export interface FlatPage {
  page: PageNode;
  depth: number;
}

/** Every page in tree order (parents before children), with its depth. */
export function flattenPages(map: SiteMap): FlatPage[] {
  const out: FlatPage[] = [];
  const visit = (parentId: string | undefined, depth: number) => {
    for (const page of childPages(map, parentId)) {
      out.push({ page, depth });
      visit(page.id, depth + 1);
    }
  };
  visit(undefined, 0);
  return out;
}

/** Makes the `order` of the children of `parentId` 0..n-1 in their current order. */
export function reindex(map: SiteMap, parentId: string | undefined) {
  childPages(map, parentId).forEach((page, index) => {
    page.order = index;
  });
}

export const pageLabel = (map: SiteMap, id: string | undefined) =>
  (id && map.pages[id]?.name) || id || '';

/** Parent chain from the top-level page down to `id` (inclusive). */
export function pathTo(map: SiteMap, id: string): PageNode[] {
  const path: PageNode[] = [];
  const seen = new Set<string>();
  for (
    let page = map.pages[id];
    page && !seen.has(page.id);
    page = map.pages[page.parentId ?? '']
  ) {
    seen.add(page.id);
    path.unshift(page);
  }
  return path;
}
