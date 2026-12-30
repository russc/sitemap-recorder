/** Components picked on a page: add (idempotent), rename, nest, delete. */
import { Signature } from '../signature';
import { ComponentInstance, Rect, Selector, SiteMap, nameKey } from '../types';
import { componentIdFor } from './basics';
import type { Result } from './pages';

export interface AddComponentInput {
  pageId: string;
  name: string;
  variant?: string;
  contentArea?: boolean;
  tag: string;
  selectors: Selector[];
  signature: Signature;
  rect?: Rect;
  text?: string;
  parentId?: string;
}

/** The css selector is what identifies an element on its page. */
export const cssOf = (selectors: Selector[]): string | undefined =>
  selectors.find((s) => s.type === 'css')?.value;

export function findComponent(
  map: SiteMap,
  pageId: string,
  selectors: Selector[],
): ComponentInstance | undefined {
  const css = cssOf(selectors);
  return css ? map.components[componentIdFor(pageId, css)] : undefined;
}

/**
 * Adds a component, or updates the existing one for the same element
 * (same page and css path), so picking an element twice never duplicates it.
 */
export function addComponent(
  map: SiteMap,
  input: AddComponentInput,
  now = Date.now(),
): Result<{ component: ComponentInstance; created: boolean; previousName?: string }> {
  const name = input.name.trim();
  if (!name) return { ok: false, error: 'A component needs a name.' };
  if (!map.pages[input.pageId]) return { ok: false, error: 'Add the page to the map first.' };
  const css = cssOf(input.selectors);
  if (!css) return { ok: false, error: 'The element has no selector.' };

  const id = componentIdFor(input.pageId, css);
  const existing = map.components[id];
  if (existing) {
    const previousName = existing.name;
    existing.name = name;
    if (input.variant !== undefined) existing.variant = cleanVariant(input.variant);
    if (input.contentArea !== undefined) applyContentArea(existing, input.contentArea);
    existing.selectors = input.selectors;
    existing.signature = input.signature;
    existing.tag = input.tag;
    if (input.rect) existing.rect = input.rect;
    if (input.text !== undefined) existing.text = input.text;
    existing.stale = undefined;
    existing.updatedAt = now;
    map.updatedAt = now;
    return { ok: true, component: existing, created: false, previousName };
  }

  const component: ComponentInstance = {
    id,
    pageId: input.pageId,
    name,
    variant: cleanVariant(input.variant),
    contentArea: input.contentArea || undefined,
    tag: input.tag,
    selectors: input.selectors,
    signature: input.signature,
    rect: input.rect,
    text: input.text,
    createdAt: now,
    updatedAt: now,
  };
  map.components[id] = component;
  if (input.parentId) setParent(map, id, input.parentId);
  map.updatedAt = now;
  return { ok: true, component, created: true };
}

/** A content area has no parts, so turning one on drops any labelled parts. */
function applyContentArea(component: ComponentInstance, on: boolean) {
  component.contentArea = on || undefined;
  if (on) component.properties = undefined;
}

/** Turns a component into a content area, or back into a plain component. */
export function setContentArea(
  map: SiteMap,
  id: string,
  on: boolean,
  now = Date.now(),
): ComponentInstance | undefined {
  const component = map.components[id];
  if (!component) return undefined;
  applyContentArea(component, on);
  component.updatedAt = now;
  map.updatedAt = now;
  return component;
}

/** Variants are free text; blank means "no variant". */
export const cleanVariant = (variant?: string): string | undefined => variant?.trim() || undefined;

export const componentsOfPage = (map: SiteMap, pageId: string) =>
  Object.values(map.components)
    .filter((c) => c.pageId === pageId)
    .sort((a, b) => a.createdAt - b.createdAt);

function isAncestor(map: SiteMap, ancestorId: string, id: string): boolean {
  const seen = new Set<string>();
  for (
    let cur = map.components[id]?.parentId;
    cur && !seen.has(cur);
    cur = map.components[cur]?.parentId
  ) {
    if (cur === ancestorId) return true;
    seen.add(cur);
  }
  return false;
}

/** Nest `id` under `parentId` (same page, no cycles); undefined makes it top-level. */
export function setParent(
  map: SiteMap,
  id: string,
  parentId: string | undefined,
  now = Date.now(),
): Result<{ component: ComponentInstance }> {
  const component = map.components[id];
  if (!component) return { ok: false, error: 'Unknown component.' };
  if (parentId) {
    const parent = map.components[parentId];
    if (!parent || parent.pageId !== component.pageId) {
      return { ok: false, error: 'The parent must be a component on the same page.' };
    }
    if (parentId === id || isAncestor(map, id, parentId)) {
      return { ok: false, error: 'A component cannot be nested inside itself.' };
    }
  }
  component.parentId = parentId;
  component.updatedAt = now;
  map.updatedAt = now;
  return { ok: true, component };
}

export function patchComponent(
  map: SiteMap,
  id: string,
  patch: Partial<
    Pick<ComponentInstance, 'stale' | 'shot' | 'clipped' | 'rect' | 'designSystemId' | 'text'>
  >,
  now = Date.now(),
): ComponentInstance | undefined {
  const component = map.components[id];
  if (!component) return undefined;
  Object.assign(component, patch);
  component.updatedAt = now;
  map.updatedAt = now;
  return component;
}

/** Sets or clears the variant of one component. */
export function setVariant(
  map: SiteMap,
  id: string,
  variant: string | undefined,
  now = Date.now(),
): ComponentInstance | undefined {
  const component = map.components[id];
  if (!component) return undefined;
  component.variant = cleanVariant(variant);
  component.updatedAt = now;
  map.updatedAt = now;
  return component;
}

/** Renames one component. Returns its previous name. */
export function renameComponent(
  map: SiteMap,
  id: string,
  name: string,
  now = Date.now(),
): Result<{ component: ComponentInstance; previousName: string }> {
  const component = map.components[id];
  if (!component) return { ok: false, error: 'Unknown component.' };
  const clean = name.trim();
  if (!clean) return { ok: false, error: 'A component needs a name.' };
  const previousName = component.name;
  component.name = clean;
  component.updatedAt = now;
  map.updatedAt = now;
  return { ok: true, component, previousName };
}

/**
 * Renames a name everywhere (all components with that name) and carries its
 * design-system mapping along. Returns how many components changed.
 */
export function renameName(map: SiteMap, from: string, to: string, now = Date.now()): number {
  const clean = to.trim();
  if (!clean) return 0;
  let changed = 0;
  for (const component of Object.values(map.components)) {
    if (nameKey(component.name) !== nameKey(from)) continue;
    component.name = clean;
    component.updatedAt = now;
    changed++;
  }
  const fromKey = nameKey(from);
  const toKey = nameKey(clean);
  if (fromKey !== toKey && fromKey in map.mappings) {
    if (!(toKey in map.mappings) || map.mappings[toKey] === null) {
      map.mappings[toKey] = map.mappings[fromKey];
    }
    delete map.mappings[fromKey];
  }
  if (changed) map.updatedAt = now;
  return changed;
}

/** Deletes a component; its children move up one level. Returns its screenshot id. */
export function deleteComponent(map: SiteMap, id: string, now = Date.now()): string | undefined {
  const component = map.components[id];
  if (!component) return undefined;
  for (const other of Object.values(map.components)) {
    if (other.parentId === id) other.parentId = component.parentId;
  }
  delete map.components[id];
  map.updatedAt = now;
  return component.shot;
}

// ---------------------------------------------------------------- views

export interface ComponentTreeNode {
  component: ComponentInstance;
  children: ComponentTreeNode[];
}

/** The components of a page as a forest following `parentId`. */
export function componentTree(map: SiteMap, pageId: string): ComponentTreeNode[] {
  const all = componentsOfPage(map, pageId);
  const nodes = new Map(
    all.map((c) => [c.id, { component: c, children: [] as ComponentTreeNode[] }]),
  );
  const roots: ComponentTreeNode[] = [];
  for (const node of nodes.values()) {
    const parent = node.component.parentId ? nodes.get(node.component.parentId) : undefined;
    (parent ? parent.children : roots).push(node);
  }
  return roots;
}

export interface NameSummary {
  name: string;
  key: string;
  count: number;
  pages: number;
  componentIds: string[];
  /** the distinct variants used with this name */
  variants: string[];
  /** screenshot id of the first instance that has one */
  shot?: string;
}

/** Every distinct name in use, with how often it appears. */
export function nameSummaries(map: SiteMap): NameSummary[] {
  const byKey = new Map<string, NameSummary>();
  for (const component of Object.values(map.components).sort((a, b) => a.createdAt - b.createdAt)) {
    const key = nameKey(component.name);
    const entry =
      byKey.get(key) ??
      ({
        name: component.name,
        key,
        count: 0,
        pages: 0,
        componentIds: [],
        variants: [],
      } as NameSummary);
    entry.count++;
    entry.componentIds.push(component.id);
    if (component.variant && !entry.variants.includes(component.variant)) {
      entry.variants.push(component.variant);
    }
    if (!entry.shot && component.shot) entry.shot = component.shot;
    byKey.set(key, entry);
  }
  for (const entry of byKey.values()) {
    entry.pages = new Set(entry.componentIds.map((id) => map.components[id].pageId)).size;
  }
  return [...byKey.values()].sort((a, b) => a.name.localeCompare(b.name));
}
