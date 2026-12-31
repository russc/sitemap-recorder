/**
 * Per-site component catalog: component display names and property name hints.
 * Parsed from a minimal JSON shape; does not depend on any external design-system package.
 */
import { nameKey } from './types';

export interface CatalogBlock {
  label: string;
  props: string[];
}

export interface ComponentCatalog {
  blocks: CatalogBlock[];
}

export type CatalogParseResult =
  | { ok: true; catalog: ComponentCatalog }
  | { ok: false; error: string };

function propsFromValue(value: unknown): string[] {
  if (Array.isArray(value)) {
    return value.filter((p): p is string => typeof p === 'string').map((p) => p.trim()).filter(Boolean);
  }
  if (value && typeof value === 'object' && !Array.isArray(value)) {
    return Object.keys(value as Record<string, unknown>);
  }
  return [];
}

/** Normalizes imported JSON into a catalog, tolerating extra fields from other tools. */
export function parseComponentCatalog(raw: unknown): CatalogParseResult {
  if (!raw || typeof raw !== 'object') {
    return { ok: false, error: 'The file must be a JSON object with a "blocks" array.' };
  }
  const blocksRaw = (raw as { blocks?: unknown }).blocks;
  if (!Array.isArray(blocksRaw)) {
    return { ok: false, error: 'Missing or invalid "blocks" array.' };
  }
  const seenLabels = new Set<string>();
  const blocks: CatalogBlock[] = [];
  for (let i = 0; i < blocksRaw.length; i++) {
    const entry = blocksRaw[i];
    if (!entry || typeof entry !== 'object') {
      return { ok: false, error: `blocks[${i}] must be an object.` };
    }
    const label = (entry as { label?: unknown }).label;
    if (typeof label !== 'string' || !label.trim()) {
      return { ok: false, error: `blocks[${i}] needs a non-empty "label".` };
    }
    const key = nameKey(label);
    if (seenLabels.has(key)) {
      return { ok: false, error: `Duplicate component label "${label.trim()}".` };
    }
    seenLabels.add(key);
    const propsRaw = (entry as { props?: unknown }).props;
    const props = [...new Set(propsFromValue(propsRaw))];
    blocks.push({ label: label.trim(), props });
  }
  return { ok: true, catalog: { blocks } };
}

export function componentLabels(catalog: ComponentCatalog | null | undefined): string[] {
  return catalog?.blocks.map((b) => b.label) ?? [];
}

export function blockForComponentName(
  catalog: ComponentCatalog | null | undefined,
  componentName: string,
): CatalogBlock | undefined {
  if (!catalog) return undefined;
  const key = nameKey(componentName);
  return catalog.blocks.find((b) => nameKey(b.label) === key);
}

export function propertyHintsFor(
  catalog: ComponentCatalog | null | undefined,
  componentName: string | undefined,
): string[] {
  if (!componentName) return [];
  return blockForComponentName(catalog, componentName)?.props ?? [];
}

/** Short summary for the settings panel. */
export function catalogSummary(catalog: ComponentCatalog | null | undefined): {
  count: number;
  preview: string;
} {
  if (!catalog?.blocks.length) return { count: 0, preview: '' };
  const labels = catalog.blocks.map((b) => b.label);
  const preview =
    labels.length <= 4 ? labels.join(', ') : `${labels.slice(0, 3).join(', ')}, …`;
  return { count: labels.length, preview };
}