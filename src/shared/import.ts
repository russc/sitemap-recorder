/**
 * Reading maps back in: a v1 map (migrated), a v2 map as stored, or a
 * `sitemap.json` export. The result is a clean SiteMap; screenshots are never
 * imported because the files are not part of the JSON.
 */
import { isV1Map, migrateV1 } from './migrate';
import { hash } from './hash';
import { componentIdFor, emptyMap } from './map/basics';
import { unionExamples } from './learning';
import {
  ComponentInstance,
  ComponentProperty,
  DEFAULT_RULES,
  DesignSystemComponent,
  LearnedExample,
  PageNode,
  PROPERTY_TYPES,
  PropertyType,
  Rules,
  SCHEMA_VERSION,
  SiteMap,
} from './types';

export type ImportResult =
  { ok: true; map: SiteMap; designSystem: DesignSystemComponent[] } | { ok: false; error: string };

type Loose = Record<string, unknown>;

const isObject = (v: unknown): v is Loose => !!v && typeof v === 'object' && !Array.isArray(v);
const str = (v: unknown, fallback = '') => (typeof v === 'string' ? v : fallback);
const num = (v: unknown, fallback = 0) => (typeof v === 'number' && isFinite(v) ? v : fallback);
const asList = <T>(v: unknown): T[] =>
  Array.isArray(v) ? (v as T[]) : isObject(v) ? (Object.values(v) as T[]) : [];

function cleanRules(v: unknown): Rules {
  const r = isObject(v) ? v : {};
  return {
    templates: asList<string>(r.templates).filter((t) => typeof t === 'string'),
    ignoreQuery: !!r.ignoreQuery,
    ignoredParams: asList<string>(r.ignoredParams).filter((t) => typeof t === 'string'),
    autoTemplate: !!r.autoTemplate,
  };
}

function cleanPage(v: Loose, now: number): PageNode | null {
  const id = str(v.id);
  const kind = v.kind === 'overlay' ? 'overlay' : 'page';
  if (!id) return null;
  return {
    id,
    kind,
    name: str(v.name) || str(v.title) || str(v.route) || id,
    route: str(v.route),
    url: str(v.url),
    title: str(v.title),
    notes: str(v.notes) || undefined,
    parentId: str(v.parentId) || undefined,
    order: num(v.order),
    requiresAuth: v.requiresAuth ? true : undefined,
    createdAt: num(v.createdAt, now),
    updatedAt: num(v.updatedAt, now),
  };
}

function cleanProperties(v: unknown): ComponentProperty[] | undefined {
  const list: ComponentProperty[] = [];
  for (const item of asList<Loose>(v)) {
    if (!isObject(item) || !str(item.name).trim() || !Array.isArray(item.path)) continue;
    const type = PROPERTY_TYPES.includes(item.type as PropertyType)
      ? (item.type as PropertyType)
      : 'other';
    list.push({
      id: str(item.id) || 'pr' + hash(str(item.name) + item.path.join('.')),
      name: str(item.name).trim(),
      type,
      path: item.path.filter((n): n is number => Number.isInteger(n) && n >= 0),
      tag: str(item.tag),
      text: str(item.text) || undefined,
    });
  }
  return list.length ? list : undefined;
}

function cleanComponent(v: Loose, now: number): ComponentInstance | null {
  const pageId = str(v.pageId);
  const name = str(v.name).trim();
  const selectors = asList<{ type: string; value: string }>(v.selectors).filter(
    (s) => isObject(s) && typeof s.value === 'string',
  ) as ComponentInstance['selectors'];
  const css = selectors.find((s) => s.type === 'css')?.value;
  if (!pageId || !name || !css || !isObject(v.signature)) return null;
  return {
    id: componentIdFor(pageId, css),
    pageId,
    parentId: str(v.parentId) || undefined,
    name,
    variant: str(v.variant).trim() || undefined,
    container: v.container ? true : undefined,
    properties: cleanProperties(v.properties),
    tag: str(v.tag),
    selectors,
    signature: v.signature as unknown as ComponentInstance['signature'],
    text: str(v.text) || undefined,
    designSystemId: (v.designSystemOverride ?? v.designSystemId) as string | null | undefined,
    createdAt: num(v.createdAt, now),
    updatedAt: num(v.updatedAt, now),
  };
}

function build(raw: Loose, origin: string, now: number): SiteMap {
  const map = emptyMap(origin, num(raw.createdAt, now));
  map.rules = { ...DEFAULT_RULES, ...cleanRules(raw.rules) };

  for (const p of asList<Loose>(raw.pages)) {
    const page = isObject(p) ? cleanPage(p, now) : null;
    if (page) map.pages[page.id] = page;
  }
  for (const page of Object.values(map.pages)) {
    if (page.parentId && !map.pages[page.parentId]) page.parentId = undefined;
  }
  for (const c of asList<Loose>(raw.components)) {
    const component = isObject(c) ? cleanComponent(c, now) : null;
    if (component && map.pages[component.pageId]) map.components[component.id] = component;
  }
  for (const component of Object.values(map.components)) {
    if (component.parentId && !map.components[component.parentId]) {
      component.parentId = undefined;
    }
  }
  if (isObject(raw.mappings)) {
    for (const [k, v] of Object.entries(raw.mappings)) {
      if (v === null || typeof v === 'string') map.mappings[k] = v;
    }
  }
  map.learned = asList<LearnedExample>(raw.learned).filter(
    (e) => isObject(e) && isObject(e.signature) && typeof e.name === 'string',
  );
  const rootId = str(raw.rootId);
  map.rootId = rootId && map.pages[rootId] ? rootId : undefined;
  return map;
}

export function parseImport(raw: unknown, origin: string): ImportResult {
  if (!isObject(raw)) return { ok: false, error: 'This is not a sitemap file.' };
  const now = Date.now();

  if (isV1Map(raw)) {
    if (raw.origin !== origin)
      return { ok: false, error: `The file is for ${raw.origin}, not ${origin}.` };
    return { ok: true, map: migrateV1(raw, now), designSystem: [] };
  }

  const fileOrigin = str(raw.origin);
  if (!fileOrigin) return { ok: false, error: 'The file has no origin.' };
  if (fileOrigin !== origin) {
    return { ok: false, error: `The file is for ${fileOrigin}, not ${origin}.` };
  }
  if (!raw.pages) return { ok: false, error: 'The file has no pages.' };

  return {
    ok: true,
    map: build(raw, origin, now),
    designSystem: asList<DesignSystemComponent>(raw.designSystem).filter(
      (c) => isObject(c) && typeof c.id === 'string' && typeof c.name === 'string',
    ),
  };
}

/**
 * Adds what is missing from `incoming` to `target`: pages and components that
 * are not there yet, unmapped names, new learned examples. Existing data wins.
 */
export function mergeImported(
  target: SiteMap,
  incoming: SiteMap,
): { pages: number; components: number } {
  let pages = 0;
  let components = 0;
  const idMap = new Map<string, string>();

  const sorted = Object.values(incoming.pages).sort(
    (a, b) => depth(incoming, a.id) - depth(incoming, b.id),
  );
  for (const page of sorted) {
    if (target.pages[page.id]) continue;
    const parentId = page.parentId && target.pages[page.parentId] ? page.parentId : undefined;
    if (page.kind === 'overlay' && !parentId) continue;
    const siblings = Object.values(target.pages).filter((p) => p.parentId === parentId);
    target.pages[page.id] = { ...page, parentId, shot: undefined, order: siblings.length };
    pages++;
  }
  for (const component of Object.values(incoming.components)) {
    if (!target.pages[component.pageId] || target.components[component.id]) continue;
    target.components[component.id] = { ...component, shot: undefined, parentId: undefined };
    idMap.set(component.id, component.id);
    components++;
  }
  for (const component of Object.values(incoming.components)) {
    const parent = component.parentId;
    if (parent && idMap.has(component.id) && target.components[parent]) {
      target.components[component.id].parentId = parent;
    }
  }
  for (const [name, id] of Object.entries(incoming.mappings)) {
    if (!(name in target.mappings)) target.mappings[name] = id;
  }
  target.learned = unionExamples(target.learned, incoming.learned);
  if (!target.rootId && incoming.rootId && target.pages[incoming.rootId])
    target.rootId = incoming.rootId;
  target.schemaVersion = SCHEMA_VERSION;
  target.updatedAt = Date.now();
  return { pages, components };
}

function depth(map: SiteMap, id: string): number {
  let d = 0;
  for (let p = map.pages[id]; p?.parentId && d < 100; p = map.pages[p.parentId]) d++;
  return d;
}
