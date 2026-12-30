/**
 * Operations on the annotations of one page: add, rename, change the kind of, nest and
 * delete the marked elements (content areas, components and properties).
 */
import { hash } from './hash';
import { Signature } from './signature';
import { ComponentInstance, ELEMENT_KINDS, ElementKind, PageDoc, Rect, Selector } from './types';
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

/** Variants are free text; blank means "no variant". */
export const cleanVariant = (variant?: string): string | undefined => variant?.trim() || undefined;

/** A property holds nothing: whatever sat inside it moves up to its own parent. */
function applyKind(doc: PageDoc, component: ComponentInstance, kind: ElementKind) {
  component.kind = kind;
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
  if (parentId) {
    const parent = doc.components[parentId];
    if (!parent) return { ok: false, error: 'Unknown parent.' };
    if (parent.kind === 'property') return { ok: false, error: 'A property cannot hold anything.' };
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
  return roots;
}
