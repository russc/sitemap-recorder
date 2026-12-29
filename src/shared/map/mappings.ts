/** Mapping free-form component names to design-system components. */
import { ComponentInstance, DesignSystemComponent, SiteMap, nameKey } from '../types';

/** `undefined` removes the mapping, `null` marks the name as deliberately unmapped. */
export function setMapping(
  map: SiteMap,
  name: string,
  designSystemId: string | null | undefined,
  now = Date.now(),
) {
  const key = nameKey(name);
  if (designSystemId === undefined) delete map.mappings[key];
  else map.mappings[key] = designSystemId;
  map.updatedAt = now;
}

/** The design-system id for one instance: its own override, else the mapping of its name. */
export function designSystemIdOf(map: SiteMap, component: ComponentInstance): string | null {
  if (component.designSystemId !== undefined) return component.designSystemId;
  return map.mappings[nameKey(component.name)] ?? null;
}

export const mappingFor = (map: SiteMap, name: string): string | null | undefined =>
  map.mappings[nameKey(name)];

/** Drops mappings and overrides that point at design-system components that no longer exist. */
export function pruneMappings(map: SiteMap, available: DesignSystemComponent[]) {
  const ids = new Set(available.map((c) => c.id));
  for (const [key, id] of Object.entries(map.mappings)) {
    if (id && !ids.has(id)) delete map.mappings[key];
  }
  for (const component of Object.values(map.components)) {
    if (component.designSystemId && !ids.has(component.designSystemId)) {
      component.designSystemId = undefined;
    }
  }
}

/** Parses a design-system list from JSON (array or `{components: []}`) or CSV (`name,category,description`). */
export function parseDesignSystem(text: string): DesignSystemComponent[] {
  const trimmed = text.trim();
  if (!trimmed) return [];

  let rows: { id?: string; name?: string; category?: string; description?: string }[] = [];
  if (trimmed.startsWith('[') || trimmed.startsWith('{')) {
    const data = JSON.parse(trimmed);
    const list = Array.isArray(data) ? data : (data.components ?? []);
    rows = list.map((item: unknown) =>
      typeof item === 'string' ? { name: item } : (item as Record<string, string>),
    );
  } else {
    const lines = trimmed.split(/\r?\n/).filter((l) => l.trim());
    const split = (line: string) =>
      line.split(',').map((cell) => cell.trim().replace(/^"|"$/g, ''));
    const header = split(lines[0]).map((h) => h.toLowerCase());
    const hasHeader = header.includes('name');
    const body = hasHeader ? lines.slice(1) : lines;
    rows = body.map((line) => {
      const cells = split(line);
      if (hasHeader) {
        const at = (key: string) => cells[header.indexOf(key)] || undefined;
        return {
          id: at('id'),
          name: at('name'),
          category: at('category'),
          description: at('description'),
        };
      }
      return { name: cells[0], category: cells[1], description: cells[2] };
    });
  }

  const seen = new Set<string>();
  const out: DesignSystemComponent[] = [];
  for (const row of rows) {
    const name = row.name?.trim();
    if (!name) continue;
    const id = (row.id?.trim() || nameKey(name).replace(/[^a-z0-9]+/g, '-')).replace(/^-|-$/g, '');
    if (!id || seen.has(id)) continue;
    seen.add(id);
    out.push({
      id,
      name,
      category: row.category?.trim() || undefined,
      description: row.description?.trim() || undefined,
    });
  }
  return out;
}
