/**
 * Keep catalog property marks nested under their component as properties, not sibling components.
 */
import type { ComponentCatalog } from './catalog';
import { blockForComponentName } from './catalog';
import { setKind } from './doc';
import { nameKey, type PageDoc } from './types';

/** True when `markName` is a prop key on the catalog block for `componentLabel`. */
export function isCatalogPropertyName(
  catalog: ComponentCatalog | null | undefined,
  componentLabel: string,
  markName: string,
): boolean {
  const block = blockForComponentName(catalog, componentLabel);
  if (!block) return false;
  const key = nameKey(markName);
  return block.props.some((p) => nameKey(p) === key);
}

/** Under a catalog-labeled component, marks named like its props become properties. */
export function alignCatalogPropertyChildren(
  doc: PageDoc,
  catalog: ComponentCatalog,
  rootId: string,
  now = Date.now(),
): void {
  const root = doc.components[rootId];
  if (!root || root.kind !== 'component') return;
  if (!blockForComponentName(catalog, root.name)) return;

  const visitParent = (parentId: string) => {
    for (const child of Object.values(doc.components)) {
      if (child.parentId !== parentId) continue;
      if (
        child.kind !== 'property' &&
        isCatalogPropertyName(catalog, root.name, child.name)
      ) {
        setKind(doc, child.id, 'property', now);
      }
      visitParent(child.id);
    }
  };
  visitParent(rootId);
}

/** Reconcile every catalog component on the page after adds or renames. */
export function applyCatalogNesting(doc: PageDoc, catalog: ComponentCatalog | null): void {
  if (!catalog) return;
  for (const c of Object.values(doc.components)) {
    if (c.kind === 'component' && blockForComponentName(catalog, c.name)) {
      alignCatalogPropertyChildren(doc, catalog, c.id);
    }
  }
}