/**
 * Operations on the annotations of one page: add, rename, change the kind of, nest and
 * delete the marked elements (content areas, components and properties).
 */
import { hash } from './hash';
import type { Signature } from './signature';
import {
  ComponentInstance,
  ELEMENT_KINDS,
  ElementKind,
  PageDoc,
  Rect,
  Selector,
  nameKey,
} from './types';
import { pageKeyOf } from './page-key';

export type Result<T> = ({ ok: true } & T) | { ok: false; error: string };

export function emptyDoc(url: string, title = '', now = Date.now()): PageDoc {
  return {
    key: pageKeyOf(url),
    url,
    title,
    createdAt: now,
    updatedAt: now,
    components: {},
  };
}

export const componentIdFor = (cssPath: string) => `c${hash(cssPath)}`;

// ---------------------------------------------------------------- components

export interface AddComponentInput {
  name: string;
  variant?: string;
  /** defaults to a component */
  kind?: ElementKind;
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

/** Panel-only grouping outline (not tied to a DOM node). */
export function isPanelGroupingOutline(
  c: Pick<ComponentInstance, 'kind' | 'selectors'>,
): boolean {
  if (c.kind !== 'area') return false;
  const css = cssOf(c.selectors);
  return css?.startsWith('sitemap-grouping:') ?? false;
}

/** Variants are free text; blank means "no variant". */
export const cleanVariant = (variant?: string): string | undefined => variant?.trim() || undefined;

/** Grouping display names must be unique on the page. */
export function groupingNameTaken(doc: PageDoc, name: string, exceptId?: string): boolean {
  const key = nameKey(name);
  return Object.values(doc.components).some(
    (c) => c.kind === 'area' && c.id !== exceptId && nameKey(c.name) === key,
  );
}

/** A property holds nothing: whatever sat inside it moves up to its own parent. */
function applyKind(doc: PageDoc, component: ComponentInstance, kind: ElementKind) {
  component.kind = kind;
  if (kind === 'area') component.parentId = undefined;
  if (kind === 'property') {
    for (const other of Object.values(doc.components)) {
      if (other.parentId === component.id) other.parentId = component.parentId;
    }
  }
  const parent = component.parentId ? doc.components[component.parentId] : undefined;
  if (parent?.kind === 'property') component.parentId = parent.parentId;
}

/** Marks written by earlier versions: area/component flag instead of a kind, parts dropped. */
export function normalizeDoc(doc: PageDoc): PageDoc {
  for (const c of Object.values(doc.components ?? {}) as (ComponentInstance & {
    contentArea?: boolean;
    properties?: unknown;
  })[]) {
    if (!ELEMENT_KINDS.includes(c.kind)) c.kind = c.contentArea ? 'area' : 'component';
    delete c.contentArea;
    delete c.properties;
    delete (c as ComponentInstance & { groupMembers?: string[] }).groupMembers;
    if (c.kind === 'area') c.parentId = undefined;
    if (isPanelGroupingOutline(c)) c.stale = undefined;
  }
  return doc;
}

/**
 * Adds a component, or updates the existing one for the same element
 * (same css path), so picking an element twice never duplicates it.
 */
export function addComponent(
  doc: PageDoc,
  input: AddComponentInput,
  now = Date.now(),
): Result<{ component: ComponentInstance; created: boolean; previousName?: string }> {
  const name = input.name.trim();
  if (!name) return { ok: false, error: 'Give it a name.' };
  if (input.kind && !ELEMENT_KINDS.includes(input.kind))
    return { ok: false, error: 'Unknown kind.' };
  const css = cssOf(input.selectors);
  if (!css) return { ok: false, error: 'The element has no selector.' };

  const id = componentIdFor(css);
  const existing = doc.components[id];
  const effectiveKind = input.kind ?? existing?.kind ?? 'component';
  if (effectiveKind === 'area') {
    return {
      ok: false,
      error: 'Add a grouping outline in the panel and put components inside it.',
    };
  }
  if (existing) {
    const previousName = existing.name;
    existing.name = name;
    if (input.variant !== undefined) existing.variant = cleanVariant(input.variant);
    if (input.kind) applyKind(doc, existing, input.kind);
    existing.selectors = input.selectors;
    existing.signature = input.signature;
    existing.tag = input.tag;
    if (input.rect) existing.rect = input.rect;
    if (input.text !== undefined) existing.text = input.text;
    existing.stale = undefined;
    existing.updatedAt = now;
    doc.updatedAt = now;
    return { ok: true, component: existing, created: false, previousName };
  }

  const component: ComponentInstance = {
    id,
    name,
    variant: cleanVariant(input.variant),
    kind: input.kind ?? 'component',
    tag: input.tag,
    selectors: input.selectors,
    signature: input.signature,
    rect: input.rect,
    text: input.text,
    createdAt: now,
    updatedAt: now,
  };
  doc.components[id] = component;
  if (input.parentId) setParent(doc, id, input.parentId);
  if (component.kind === 'property') applyKind(doc, component, 'property');
  doc.updatedAt = now;
  return { ok: true, component, created: true };
}

export const componentList = (doc: PageDoc) =>
  Object.values(doc.components).sort((a, b) => a.createdAt - b.createdAt);

const PANEL_GROUPING_SIGNATURE: Signature = {
  tag: 'grouping',
  classes: [],
  attrs: [],
  kids: '',
  size: 'w0:unknown',
};

/** A unused grouping name for the panel "add grouping" control. */
export function defaultGroupingName(doc: PageDoc): string {
  if (!groupingNameTaken(doc, 'Grouping')) return 'Grouping';
  for (let n = 2; n < 1000; n++) {
    const name = `Grouping ${n}`;
    if (!groupingNameTaken(doc, name)) return name;
  }
  return `Grouping ${Date.now()}`;
}

/** Top-to-bottom, left-to-right when rects are known; otherwise creation order. */
export function compareMarkLayout(a: ComponentInstance, b: ComponentInstance): number {
  const ay = a.rect?.y ?? Number.POSITIVE_INFINITY;
  const by = b.rect?.y ?? Number.POSITIVE_INFINITY;
  if (ay !== by) return ay - by;
  const ax = a.rect?.x ?? 0;
  const bx = b.rect?.x ?? 0;
  if (ax !== bx) return ax - bx;
  return a.createdAt - b.createdAt;
}

/** Marks sharing the same parent, in on-page layout order. */
export function orderedSiblings(doc: PageDoc, parentId: string | null) {
  return componentList(doc)
    .filter((c) => (c.parentId ?? null) === parentId)
    .sort(compareMarkLayout);
}

/** Component marks under the same parent. */
export function siblingComponents(doc: PageDoc, parentId: string | null) {
  return orderedSiblings(doc, parentId).filter((c) => c.kind === 'component');
}

/** True when this component and its next sibling are both components (can form a grouping). */
export function canGroupWithNextSibling(doc: PageDoc, id: string): boolean {
  const mark = doc.components[id];
  if (!mark || mark.kind !== 'component') return false;
  const siblings = orderedSiblings(doc, mark.parentId ?? null);
  const idx = siblings.findIndex((c) => c.id === id);
  const next = siblings[idx + 1];
  return next?.kind === 'component';
}

/**
 * Adds a grouping outline from the panel (not tied to a page element).
 * Groupings are always top-level; put components inside them with Inside.
 * `afterId` is a top-level sibling id used only to sort the new row in the list.
 */
export function insertGrouping(
  doc: PageDoc,
  afterId?: string | null,
  name?: string,
  now = Date.now(),
): Result<{ component: ComponentInstance }> {
  const title = (name ?? defaultGroupingName(doc)).trim();
  if (!title) return { ok: false, error: 'Give the grouping a name.' };
  if (groupingNameTaken(doc, title)) return { ok: false, error: 'Another grouping already uses this name.' };

  const siblings = orderedSiblings(doc, null);
  let createdAt = now;
  if (afterId) {
    const idx = siblings.findIndex((r) => r.id === afterId);
    if (idx >= 0) {
      const slot = siblings[idx]!.createdAt + 1;
      let floor = slot;
      for (const r of siblings.slice(idx + 1)) {
        if (r.createdAt <= floor) {
          floor += 1;
          r.createdAt = floor;
          r.updatedAt = now;
        } else {
          floor = r.createdAt;
        }
      }
      createdAt = slot;
    }
  } else if (siblings.length) {
    createdAt = siblings[0]!.createdAt - 1;
  }

  const id = `g${hash(`${doc.key}:${createdAt}:${title}:${Math.random()}`)}`;
  const component: ComponentInstance = {
    id,
    kind: 'area',
    name: title,
    tag: 'grouping',
    selectors: [{ type: 'css', value: `sitemap-grouping:${id}` }],
    signature: PANEL_GROUPING_SIGNATURE,
    createdAt,
    updatedAt: now,
  };
  doc.components[id] = component;
  doc.updatedAt = now;
  return { ok: true, component };
}

/** Wraps this component and the next sibling (both must be components) in a new grouping. */
export function groupWithNextSibling(
  doc: PageDoc,
  id: string,
  now = Date.now(),
): Result<{ grouping: ComponentInstance }> {
  const mark = doc.components[id];
  if (!mark || mark.kind !== 'component') {
    return { ok: false, error: 'Only components can be grouped with a sibling.' };
  }
  const among = mark.parentId ?? null;
  const siblings = orderedSiblings(doc, among);
  const idx = siblings.findIndex((c) => c.id === id);
  const next = siblings[idx + 1];
  if (!next || next.kind !== 'component') {
    return { ok: false, error: 'The next sibling must also be a component.' };
  }

  const inserted = insertGrouping(doc, id, undefined, now);
  if (!inserted.ok) return inserted;
  const grouping = inserted.component;
  const first = setParent(doc, id, grouping.id, now);
  if (!first.ok) return first;
  const second = setParent(doc, next.id, grouping.id, now);
  if (!second.ok) return second;
  return { ok: true, grouping };
}

/** How many component siblings share this mark's parent (for "group all"). */
export function siblingComponentCount(doc: PageDoc, id: string): number {
  const mark = doc.components[id];
  if (!mark || mark.kind !== 'component') return 0;
  return siblingComponents(doc, mark.parentId ?? null).length;
}

/** True on the first component in layout order when there are two or more at the same level. */
export function canGroupAllComponentSiblings(doc: PageDoc, id: string): boolean {
  const mark = doc.components[id];
  if (!mark || mark.kind !== 'component') return false;
  const among = mark.parentId ?? null;
  const comps = siblingComponents(doc, among);
  return comps.length >= 2 && comps[0]!.id === id;
}

/**
 * Wraps every component sibling at this mark's level in one grouping
 * (for DOM siblings that share no wrapper element).
 */
export function groupAllComponentSiblings(
  doc: PageDoc,
  id: string,
  now = Date.now(),
): Result<{ grouping: ComponentInstance }> {
  const mark = doc.components[id];
  if (!mark || mark.kind !== 'component') {
    return { ok: false, error: 'Only components can be grouped.' };
  }
  const among = mark.parentId ?? null;
  const comps = siblingComponents(doc, among);
  if (comps.length < 2) {
    return { ok: false, error: 'Mark at least two sibling components at the same level.' };
  }
  const inserted = insertGrouping(doc, comps[0]!.id, undefined, now);
  if (!inserted.ok) return inserted;
  const grouping = inserted.component;
  for (const c of comps) {
    const r = setParent(doc, c.id, grouping.id, now);
    if (!r.ok) return r;
  }
  return { ok: true, grouping };
}

function isAncestor(doc: PageDoc, ancestorId: string, id: string): boolean {
  const seen = new Set<string>();
  for (
    let cur = doc.components[id]?.parentId;
    cur && !seen.has(cur);
    cur = doc.components[cur]?.parentId
  ) {
    if (cur === ancestorId) return true;
    seen.add(cur);
  }
  return false;
}

/** Nest `id` under `parentId` (no cycles); undefined makes it top-level. */
export function setParent(
  doc: PageDoc,
  id: string,
  parentId: string | undefined,
  now = Date.now(),
): Result<{ component: ComponentInstance }> {
  const component = doc.components[id];
  if (!component) return { ok: false, error: 'Unknown component.' };
  if (component.kind === 'area' && parentId) {
    return { ok: false, error: 'A grouping cannot be nested inside anything.' };
  }
  if (parentId) {
    const parent = doc.components[parentId];
    if (!parent) return { ok: false, error: 'Unknown parent.' };
    if (parent.kind === 'property') return { ok: false, error: 'A property cannot hold anything.' };
    if (parent.kind === 'area' && component.kind === 'area') {
      return { ok: false, error: 'A grouping cannot be nested inside another grouping.' };
    }
    if (parentId === id || isAncestor(doc, id, parentId)) {
      return { ok: false, error: 'A component cannot be nested inside itself.' };
    }
  }
  component.parentId = parentId;
  component.updatedAt = now;
  doc.updatedAt = now;
  return { ok: true, component };
}

export function patchComponent(
  doc: PageDoc,
  id: string,
  patch: Partial<Pick<ComponentInstance, 'stale' | 'rect' | 'text'>>,
  now = Date.now(),
): ComponentInstance | undefined {
  const component = doc.components[id];
  if (!component) return undefined;
  Object.assign(component, patch);
  component.updatedAt = now;
  doc.updatedAt = now;
  return component;
}

/** Sets or clears the variant of one component. */
export function setVariant(
  doc: PageDoc,
  id: string,
  variant: string | undefined,
  now = Date.now(),
): ComponentInstance | undefined {
  const component = doc.components[id];
  if (!component) return undefined;
  component.variant = cleanVariant(variant);
  component.updatedAt = now;
  doc.updatedAt = now;
  return component;
}

/** Changes what an element is marked as. */
export function setKind(
  doc: PageDoc,
  id: string,
  kind: ElementKind,
  now = Date.now(),
): ComponentInstance | undefined {
  const component = doc.components[id];
  if (!component || !ELEMENT_KINDS.includes(kind)) return undefined;
  if (kind === 'area') return undefined;
  applyKind(doc, component, kind);
  component.updatedAt = now;
  doc.updatedAt = now;
  return component;
}

/** Renames one component. Returns its previous name. */
export function renameComponent(
  doc: PageDoc,
  id: string,
  name: string,
  now = Date.now(),
): Result<{ component: ComponentInstance; previousName: string }> {
  const component = doc.components[id];
  if (!component) return { ok: false, error: 'Unknown component.' };
  const clean = name.trim();
  if (!clean) return { ok: false, error: 'Give it a name.' };
  if (component.kind === 'area' && groupingNameTaken(doc, clean, id)) {
    return { ok: false, error: 'Another grouping already uses this name.' };
  }
  const previousName = component.name;
  component.name = clean;
  component.updatedAt = now;
  doc.updatedAt = now;
  return { ok: true, component, previousName };
}

/** Deletes a component; its children move up one level. */
export function deleteComponent(doc: PageDoc, id: string, now = Date.now()): boolean {
  const component = doc.components[id];
  if (!component) return false;
  for (const other of Object.values(doc.components)) {
    if (other.parentId === id) other.parentId = component.parentId;
  }
  delete doc.components[id];
  doc.updatedAt = now;
  return true;
}

// ---------------------------------------------------------------- views

export interface ComponentTreeNode {
  component: ComponentInstance;
  children: ComponentTreeNode[];
}

/** The components of a page as a forest following `parentId`. */
export function componentTree(doc: PageDoc): ComponentTreeNode[] {
  const nodes = new Map(
    componentList(doc).map((c) => [c.id, { component: c, children: [] as ComponentTreeNode[] }]),
  );
  const roots: ComponentTreeNode[] = [];
  for (const node of nodes.values()) {
    const parent = node.component.parentId ? nodes.get(node.component.parentId) : undefined;
    (parent ? parent.children : roots).push(node);
  }
  const sortNodes = (list: ComponentTreeNode[]) =>
    list.sort((a, b) => compareMarkLayout(a.component, b.component));
  sortNodes(roots);
  for (const node of nodes.values()) sortNodes(node.children);
  return roots;
}
