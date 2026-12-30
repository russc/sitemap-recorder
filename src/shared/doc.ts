/**
 * Operations on the annotations of one page: add, rename, nest and delete
 * components and content areas, and label their parts.
 */
import { hash } from './hash';
import { Signature } from './signature';
import {
  ComponentInstance,
  ComponentProperty,
  PROPERTY_TYPES,
  PageDoc,
  PropertyType,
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

/** Variants are free text; blank means "no variant". */
export const cleanVariant = (variant?: string): string | undefined => variant?.trim() || undefined;

/** A content area has no parts, so turning one on drops any labelled parts. */
function applyContentArea(component: ComponentInstance, on: boolean) {
  component.contentArea = on || undefined;
  if (on) component.properties = undefined;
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
  if (!name) return { ok: false, error: 'A component needs a name.' };
  const css = cssOf(input.selectors);
  if (!css) return { ok: false, error: 'The element has no selector.' };

  const id = componentIdFor(css);
  const existing = doc.components[id];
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
    doc.updatedAt = now;
    return { ok: true, component: existing, created: false, previousName };
  }

  const component: ComponentInstance = {
    id,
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
  doc.components[id] = component;
  if (input.parentId) setParent(doc, id, input.parentId);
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

/** Turns a component into a content area, or back into a plain component. */
export function setContentArea(
  doc: PageDoc,
  id: string,
  on: boolean,
  now = Date.now(),
): ComponentInstance | undefined {
  const component = doc.components[id];
  if (!component) return undefined;
  applyContentArea(component, on);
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
  if (!clean) return { ok: false, error: 'A component needs a name.' };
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

// ---------------------------------------------------------------- parts (labelled elements inside a component)

export interface PropertyInput {
  name: string;
  type: PropertyType;
  path: number[];
  tag: string;
  text?: string;
}

const sameNumbers = (a: number[], b: number[]) =>
  a.length === b.length && a.every((n, i) => n === b[i]);

/** The property whose element is at `path` inside the component, if any. */
export const propertyAt = (component: ComponentInstance, path: number[]) =>
  component.properties?.find((p) => sameNumbers(p.path, path));

const propertyId = (path: number[]) => 'pr' + hash(path.join('.'));

function nameTaken(component: ComponentInstance, name: string, exceptId?: string): boolean {
  return (component.properties ?? []).some(
    (p) => p.id !== exceptId && nameKey(p.name) === nameKey(name),
  );
}

function touch(doc: PageDoc, component: ComponentInstance, now: number) {
  component.updatedAt = now;
  doc.updatedAt = now;
}

/**
 * Labels the element at `input.path`. Labelling the same element again renames it;
 * a name that another part already uses is refused.
 */
export function addProperty(
  doc: PageDoc,
  componentId: string,
  input: PropertyInput,
  now = Date.now(),
): Result<{ property: ComponentProperty; created: boolean }> {
  const component = doc.components[componentId];
  if (!component) return { ok: false, error: 'Unknown component.' };
  if (component.contentArea) return { ok: false, error: 'A content area has no parts.' };
  const name = input.name.trim();
  if (!name) return { ok: false, error: 'A property needs a name.' };
  if (!PROPERTY_TYPES.includes(input.type)) return { ok: false, error: 'Unknown property type.' };

  const existing = propertyAt(component, input.path);
  if (nameTaken(component, name, existing?.id)) {
    return { ok: false, error: `This component already has a property called "${name}".` };
  }

  if (existing) {
    existing.name = name;
    existing.type = input.type;
    existing.tag = input.tag;
    if (input.text !== undefined) existing.text = input.text || undefined;
    touch(doc, component, now);
    return { ok: true, property: existing, created: false };
  }

  const property: ComponentProperty = {
    id: propertyId(input.path),
    name,
    type: input.type,
    path: input.path,
    tag: input.tag,
    text: input.text || undefined,
  };
  component.properties = [...(component.properties ?? []), property];
  touch(doc, component, now);
  return { ok: true, property, created: true };
}

export function renameProperty(
  doc: PageDoc,
  componentId: string,
  propertyId: string,
  patch: { name?: string; type?: PropertyType },
  now = Date.now(),
): Result<{ property: ComponentProperty }> {
  const component = doc.components[componentId];
  const property = component?.properties?.find((p) => p.id === propertyId);
  if (!component || !property) return { ok: false, error: 'Unknown property.' };

  if (patch.name !== undefined) {
    const name = patch.name.trim();
    if (!name) return { ok: false, error: 'A property needs a name.' };
    if (nameTaken(component, name, property.id)) {
      return { ok: false, error: `This component already has a property called "${name}".` };
    }
    property.name = name;
  }
  if (patch.type && PROPERTY_TYPES.includes(patch.type)) property.type = patch.type;
  touch(doc, component, now);
  return { ok: true, property };
}

export function deleteProperty(
  doc: PageDoc,
  componentId: string,
  propertyId: string,
  now = Date.now(),
): boolean {
  const component = doc.components[componentId];
  if (!component?.properties) return false;
  const before = component.properties.length;
  component.properties = component.properties.filter((p) => p.id !== propertyId);
  if (!component.properties.length) component.properties = undefined;
  if (before === (component.properties?.length ?? 0)) return false;
  touch(doc, component, now);
  return true;
}

/**
 * Gives every target component the same labelled parts as the source.
 * Targets that already have properties are left alone (existing labels win).
 * Returns the ids that were changed.
 */
export function copyProperties(
  doc: PageDoc,
  fromId: string,
  toIds: string[],
  now = Date.now(),
): string[] {
  const source = doc.components[fromId];
  if (!source?.properties?.length) return [];
  const changed: string[] = [];
  for (const id of toIds) {
    const target = doc.components[id];
    if (!target || target.id === source.id || target.contentArea || target.properties?.length)
      continue;
    target.properties = source.properties.map((p) => ({ ...p }));
    touch(doc, target, now);
    changed.push(id);
  }
  return changed;
}
