/** Per-origin component catalog storage. */
import type { ComponentCatalog } from '../shared/catalog';
import { runtime, saveCatalogs } from './state';

export const catalogFor = (origin: string): ComponentCatalog | null =>
  runtime.catalogs[origin] ?? null;

export async function updateCatalog(origin: string, catalog: ComponentCatalog | null) {
  if (catalog) runtime.catalogs[origin] = catalog;
  else delete runtime.catalogs[origin];
  await saveCatalogs();
}