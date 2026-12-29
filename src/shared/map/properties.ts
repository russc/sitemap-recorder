/** Labelled parts of a single component, for example the image and title of a card. */
import { hash } from '../hash';
import {
  ComponentInstance,
  ComponentProperty,
  PROPERTY_TYPES,
  PropertyType,
  SiteMap,
  nameKey,
} from '../types';
import type { Result } from './pages';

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

function touch(map: SiteMap, component: ComponentInstance, now: number) {
  component.updatedAt = now;
  map.updatedAt = now;
}

/**
 * Labels the element at `input.path`. Labelling the same element again renames it;
 * a name that another part already uses is refused.
 */
export function addProperty(
  map: SiteMap,
  componentId: string,
  input: PropertyInput,
  now = Date.now(),
): Result<{ property: ComponentProperty; created: boolean }> {
  const component = map.components[componentId];
  if (!component) return { ok: false, error: 'Unknown component.' };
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
    touch(map, component, now);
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
  touch(map, component, now);
  return { ok: true, property, created: true };
}

export function renameProperty(
  map: SiteMap,
  componentId: string,
  propertyId: string,
  patch: { name?: string; type?: PropertyType },
  now = Date.now(),
): Result<{ property: ComponentProperty }> {
  const component = map.components[componentId];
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
  touch(map, component, now);
  return { ok: true, property };
}

export function deleteProperty(
  map: SiteMap,
  componentId: string,
  propertyId: string,
  now = Date.now(),
): boolean {
  const component = map.components[componentId];
  if (!component?.properties) return false;
  const before = component.properties.length;
  component.properties = component.properties.filter((p) => p.id !== propertyId);
  if (!component.properties.length) component.properties = undefined;
  if (before === (component.properties?.length ?? 0)) return false;
  touch(map, component, now);
  return true;
}

/**
 * Gives every target component the same labelled parts as the source.
 * Targets that already have properties are left alone (existing labels win).
 * Returns the ids that were changed.
 */
export function copyProperties(
  map: SiteMap,
  fromId: string,
  toIds: string[],
  now = Date.now(),
): string[] {
  const source = map.components[fromId];
  if (!source?.properties?.length) return [];
  const changed: string[] = [];
  for (const id of toIds) {
    const target = map.components[id];
    if (!target || target.id === source.id || target.properties?.length) continue;
    target.properties = source.properties.map((p) => ({ ...p }));
    touch(map, target, now);
    changed.push(id);
  }
  return changed;
}
