/** Adding, editing, moving and deleting pages (everything is manual: nothing is added automatically). */
import { PageKind, PageNode, SiteMap, nameKey } from '../types';
import {
  childPages,
  componentIdFor,
  descendantIds,
  overlayIdFor,
  pageIdFor,
  reindex,
  routeFor,
} from './basics';

export type Result<T> = ({ ok: true } & T) | { ok: false; error: string };

export interface AddPageInput {
  url: string;
  /** document.title of the tab */
  title: string;
  /** your own name for the page */
  name: string;
  kind?: PageKind;
  /** required for overlays (the page it opens on); optional otherwise */
  parentId?: string | null;
  /** index among the siblings; defaults to the end */
  position?: number;
}

/** True when a sibling of `parentId` other than `exceptId` already has this name. */
export function siblingNameTaken(
  map: SiteMap,
  parentId: string | undefined,
  name: string,
  exceptId?: string,
): boolean {
  return childPages(map, parentId).some(
    (p) => p.id !== exceptId && nameKey(p.name) === nameKey(name),
  );
}

/** The page a tab URL belongs to (pages only; overlays are chosen by hand). */
export function findPageByUrl(map: SiteMap, url: string): PageNode | undefined {
  return map.pages[pageIdFor(routeFor(map, url))];
}

export function addPage(
  map: SiteMap,
  input: AddPageInput,
  now = Date.now(),
): Result<{ page: PageNode; created: boolean }> {
  const kind = input.kind ?? 'page';
  const name = input.name.trim();
  if (!name) return { ok: false, error: 'A page needs a name.' };

  const parentId = input.parentId ?? undefined;
  if (parentId && !map.pages[parentId])
    return { ok: false, error: 'The parent page does not exist.' };
  if (kind === 'overlay' && !parentId) {
    return { ok: false, error: 'An overlay must belong to the page it opens on.' };
  }

  const route = routeFor(map, input.url);
  const id = kind === 'overlay' ? overlayIdFor(parentId!, name) : pageIdFor(route);
  const existing = map.pages[id];
  if (existing) return { ok: true, page: existing, created: false };

  if (siblingNameTaken(map, parentId, name)) {
    return { ok: false, error: `A sibling page is already called "${name}".` };
  }

  const page: PageNode = {
    id,
    kind,
    name,
    route,
    url: input.url,
    title: input.title,
    parentId,
    order: 0,
    createdAt: now,
    updatedAt: now,
  };
  map.pages[id] = page;

  const siblings = childPages(map, parentId).filter((p) => p.id !== id);
  const position = Math.max(0, Math.min(input.position ?? siblings.length, siblings.length));
  siblings.splice(position, 0, page);
  siblings.forEach((p, index) => (p.order = index));

  map.updatedAt = now;
  return { ok: true, page, created: true };
}

export function updatePage(
  map: SiteMap,
  id: string,
  patch: Partial<Pick<PageNode, 'name' | 'notes' | 'requiresAuth'>>,
  now = Date.now(),
): Result<{ page: PageNode }> {
  const page = map.pages[id];
  if (!page) return { ok: false, error: 'Unknown page.' };

  if (patch.name !== undefined) {
    const name = patch.name.trim();
    if (!name) return { ok: false, error: 'A page needs a name.' };
    if (siblingNameTaken(map, page.parentId, name, id)) {
      return { ok: false, error: `A sibling page is already called "${name}".` };
    }
    page.name = name;
  }
  if (patch.notes !== undefined) page.notes = patch.notes || undefined;
  if (patch.requiresAuth !== undefined) page.requiresAuth = patch.requiresAuth || undefined;
  page.updatedAt = now;
  map.updatedAt = now;
  return { ok: true, page };
}

// ---------------------------------------------------------------- moving

/** Move `id` under `parentId` (null = top level) at `index` among its new siblings. */
export function movePage(
  map: SiteMap,
  id: string,
  parentId: string | null,
  index?: number,
  now = Date.now(),
): Result<{ page: PageNode }> {
  const page = map.pages[id];
  if (!page) return { ok: false, error: 'Unknown page.' };
  const target = parentId ?? undefined;
  if (target && !map.pages[target]) return { ok: false, error: 'The new parent does not exist.' };
  if (target === id || (target && descendantIds(map, id).includes(target))) {
    return { ok: false, error: 'A page cannot be moved into itself or one of its children.' };
  }
  if (page.kind === 'overlay' && !target) {
    return { ok: false, error: 'An overlay must stay under a page.' };
  }
  if (siblingNameTaken(map, target, page.name, id)) {
    return { ok: false, error: `The new parent already has a page called "${page.name}".` };
  }

  const oldParent = page.parentId;
  page.parentId = target;
  const siblings = childPages(map, target).filter((p) => p.id !== id);
  const position = Math.max(0, Math.min(index ?? siblings.length, siblings.length));
  siblings.splice(position, 0, page);
  siblings.forEach((p, i) => (p.order = i));
  if (oldParent !== target) reindex(map, oldParent);

  page.updatedAt = now;
  map.updatedAt = now;
  return { ok: true, page };
}

/**
 * Makes `id` the top of the tree: it becomes parentless and every other
 * top-level page is placed under it.
 */
export function setRoot(map: SiteMap, id: string, now = Date.now()): Result<{ page: PageNode }> {
  const page = map.pages[id];
  if (!page) return { ok: false, error: 'Unknown page.' };
  if (page.kind === 'overlay') return { ok: false, error: 'An overlay cannot be the root.' };

  const others = childPages(map, undefined).filter((p) => p.id !== id);
  const oldParent = page.parentId;
  page.parentId = undefined;
  for (const other of others) other.parentId = id;
  reindex(map, id);
  reindex(map, undefined);
  if (oldParent) reindex(map, oldParent);
  map.rootId = id;
  map.updatedAt = now;
  return { ok: true, page };
}

// ---------------------------------------------------------------- deleting

export type DeleteMode = 'cascade' | 'promote';

/**
 * Deletes a page together with its components. With `cascade` the whole
 * subtree goes; with `promote` the children move up to the deleted page's parent.
 * Returns the ids of screenshots that are no longer referenced.
 */
export function deletePage(
  map: SiteMap,
  id: string,
  mode: DeleteMode,
  now = Date.now(),
): Result<{ removedShots: string[] }> {
  const page = map.pages[id];
  if (!page) return { ok: false, error: 'Unknown page.' };

  const removed = mode === 'cascade' ? [id, ...descendantIds(map, id)] : [id];
  const removedShots: string[] = [];

  if (mode === 'promote') {
    const parentId = page.parentId;
    const siblings = childPages(map, parentId);
    const at = siblings.findIndex((p) => p.id === id);
    const children = childPages(map, id);
    const blocked = children.find((c) =>
      siblings.some((s) => s.id !== id && nameKey(s.name) === nameKey(c.name)),
    );
    if (blocked) {
      return { ok: false, error: `"${blocked.name}" would clash with a sibling after promotion.` };
    }
    if (!parentId && children.some((c) => c.kind === 'overlay')) {
      return { ok: false, error: 'Overlays cannot be promoted to the top level.' };
    }
    const order = [...siblings.slice(0, at), ...children, ...siblings.slice(at + 1)].filter(
      (p) => p.id !== id,
    );
    for (const child of children) child.parentId = parentId;
    order.forEach((p, i) => (p.order = i));
  }

  for (const removedId of removed) {
    const removedPage = map.pages[removedId];
    if (removedPage?.shot) removedShots.push(removedPage.shot);
    delete map.pages[removedId];
  }
  for (const component of Object.values(map.components)) {
    if (!removed.includes(component.pageId)) continue;
    if (component.shot) removedShots.push(component.shot);
    delete map.components[component.id];
  }
  if (map.rootId && !map.pages[map.rootId]) map.rootId = undefined;
  reindex(map, page.parentId);
  map.updatedAt = now;
  return { ok: true, removedShots };
}

// ---------------------------------------------------------------- re-keying

/**
 * Moves a page to a new id and fixes every reference: its children, its
 * components (their ids contain the page id) and the overlays named after it.
 */
function renameId(map: SiteMap, oldId: string, newId: string) {
  const page = map.pages[oldId];
  delete map.pages[oldId];
  page.id = newId;
  map.pages[newId] = page;
  for (const other of Object.values(map.pages))
    if (other.parentId === oldId) other.parentId = newId;
  if (map.rootId === oldId) map.rootId = newId;

  const componentIds = new Map<string, string>();
  for (const component of Object.values(map.components)) {
    if (component.pageId !== oldId) continue;
    const css = component.selectors.find((s) => s.type === 'css')?.value ?? component.id;
    componentIds.set(component.id, componentIdFor(newId, css));
  }
  for (const [from, to] of componentIds) {
    const component = map.components[from];
    delete map.components[from];
    component.id = to;
    component.pageId = newId;
    map.components[to] = component;
  }
  for (const component of Object.values(map.components)) {
    if (component.parentId && componentIds.has(component.parentId)) {
      component.parentId = componentIds.get(component.parentId);
    }
  }

  const prefix = `overlay|${oldId}|`;
  for (const overlay of Object.values(map.pages)) {
    if (overlay.id.startsWith(prefix))
      renameId(map, overlay.id, `overlay|${newId}|${overlay.id.slice(prefix.length)}`);
  }
}

/** Folds `srcId` into the existing page `dstId`: children and new components move over. */
function mergeInto(map: SiteMap, srcId: string, dstId: string, removedShots: string[]) {
  const src = map.pages[srcId];
  const dst = map.pages[dstId];
  const movedChildren = childPages(map, srcId);
  for (const child of movedChildren) {
    child.parentId = dstId;
    child.order = 1e6 + child.order;
  }
  reindex(map, dstId);

  const have = new Set(
    Object.values(map.components)
      .filter((c) => c.pageId === dstId)
      .map((c) => c.selectors.find((s) => s.type === 'css')?.value),
  );
  for (const component of Object.values(map.components)) {
    if (component.pageId !== srcId) continue;
    const css = component.selectors.find((s) => s.type === 'css')?.value;
    delete map.components[component.id];
    if (have.has(css)) {
      if (component.shot) removedShots.push(component.shot);
      continue;
    }
    component.pageId = dstId;
    component.id = componentIdFor(dstId, css ?? component.id);
    map.components[component.id] = component;
  }
  if (src.shot && dst.shot) removedShots.push(src.shot);
  else if (src.shot) dst.shot = src.shot;
  delete map.pages[srcId];
  if (map.rootId === srcId) map.rootId = dstId;
  reindex(map, src.parentId);
}

/** Point a page at a different URL (for example `/item/7` instead of `/item/3`), keeping its name and children. */
export function repointPage(
  map: SiteMap,
  id: string,
  url: string,
  title?: string,
  now = Date.now(),
): Result<{ page: PageNode }> {
  const page = map.pages[id];
  if (!page) return { ok: false, error: 'Unknown page.' };
  const route = routeFor(map, url);

  if (page.kind === 'page') {
    const newId = pageIdFor(route);
    if (newId !== id) {
      if (map.pages[newId]) return { ok: false, error: 'Another page already uses that route.' };
      renameId(map, id, newId);
    }
  }
  // renameId keeps the same object, so `page` is still the live record
  page.route = route;
  page.url = url;
  if (title !== undefined) page.title = title;
  page.updatedAt = now;
  map.updatedAt = now;
  return { ok: true, page };
}

/**
 * Recomputes every page route with new normalization rules. Pages that now
 * share a route are merged. Returns the ids of screenshots that were dropped.
 */
export function applyRules(map: SiteMap, rules: SiteMap['rules'], now = Date.now()): string[] {
  map.rules = rules;
  const removedShots: string[] = [];
  const pages = Object.values(map.pages)
    .filter((p) => p.kind === 'page')
    .sort((a, b) => a.createdAt - b.createdAt);

  for (const page of pages) {
    if (map.pages[page.id] !== page) continue; // already merged into another page
    const route = routeFor(map, page.url);
    const newId = pageIdFor(route);
    if (newId !== page.id) {
      if (map.pages[newId]) mergeInto(map, page.id, newId, removedShots);
      else renameId(map, page.id, newId);
    }
    const survivor = map.pages[newId];
    if (survivor) survivor.route = route;
  }
  map.updatedAt = now;
  return removedShots;
}
