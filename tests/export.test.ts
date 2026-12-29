import { describe, expect, it } from 'vitest';
import { buildExportJson } from '../src/shared/export';
import { parseImport } from '../src/shared/import';
import { addComponent, addPage, emptyMap, setMapping } from '../src/shared/sitemap';
import { buildTree } from '../src/shared/tree';
import { ORIGIN, selectorsFor, signatureOf, url } from './helpers';

const designSystem = [{ id: 'ds-card', name: 'Card', category: 'Content' }];

function sampleMap() {
  const map = emptyMap(ORIGIN);
  const page = (
    path: string,
    name: string,
    parentId?: string,
    kind: 'page' | 'overlay' = 'page',
  ) => {
    const r = addPage(map, { url: url(path), title: name, name, parentId, kind });
    if (!r.ok) throw new Error(r.error);
    return r.page;
  };
  const home = page('/', 'Home');
  const shop = page('/shop', 'Shop', home.id);
  const cart = page('/shop', 'Cart drawer', shop.id, 'overlay');

  const add = (pageId: string, name: string, css: string, parentId?: string) => {
    const r = addComponent(map, {
      pageId,
      name,
      tag: 'app-card',
      selectors: selectorsFor(css),
      signature: signatureOf(),
      parentId,
    });
    if (!r.ok) throw new Error(r.error);
    return r.component;
  };
  const grid = add(shop.id, 'Product grid', 'main > .grid');
  const card = add(shop.id, 'Product Card', 'main > .grid > app-card', grid.id);
  add(cart.id, 'Cart line', '.drawer > app-line');
  setMapping(map, 'Product Card', 'ds-card');
  return { map, home, shop, cart, grid, card };
}

describe('viewer tree', () => {
  it('puts components below their page and sub-pages after them', () => {
    const { map, home, shop, grid, card, cart } = sampleMap();
    const root = buildTree(map, designSystem, { components: true, overlays: true });

    expect(root.id).toBe(home.id);
    const shopNode = root.children[0];
    expect(shopNode.id).toBe(shop.id);
    expect(shopNode.children.map((c) => c.id)).toEqual([grid.id, cart.id]);
    expect(shopNode.children[0].children[0]).toMatchObject({ id: card.id, sub: 'Card' });
  });

  it('can hide components and overlays', () => {
    const { map } = sampleMap();
    const root = buildTree(map, designSystem, { components: false, overlays: false });
    expect(root.children).toHaveLength(1);
    expect(root.children[0].children).toHaveLength(0);
  });

  it('adds a virtual root above several top-level pages', () => {
    const map = emptyMap(ORIGIN);
    addPage(map, { url: url('/a'), title: 'A', name: 'A' });
    addPage(map, { url: url('/b'), title: 'B', name: 'B' });
    const root = buildTree(map, [], { components: true, overlays: true });
    expect(root.kind).toBe('root');
    expect(root.children).toHaveLength(2);
  });
});

describe('json export', () => {
  it('nests components in pages and names the design-system component', () => {
    const { map, shop, card } = sampleMap();
    const json = buildExportJson(map, designSystem, { [card.id]: 'screenshots/card.jpg' });

    const shopJson = (json.tree[0] as { children: { id: string; components: unknown[] }[] })
      .children[0];
    expect(shopJson.id).toBe(shop.id);
    expect(shopJson.components).toHaveLength(1);
    expect(json.components[card.id]).toMatchObject({
      screenshot: 'screenshots/card.jpg',
      designSystem: { id: 'ds-card', name: 'Card' },
    });
    expect(json.summary).toMatchObject({ pages: 3, components: 3, mappedComponents: 1 });
    expect(json.catalog[0]).toMatchObject({ name: 'Card' });
  });

  it('can be imported again', () => {
    const { map } = sampleMap();
    const json = JSON.parse(JSON.stringify(buildExportJson(map, designSystem)));
    const result = parseImport(json, ORIGIN);
    if (!result.ok) throw new Error(result.error);

    expect(Object.keys(result.map.pages)).toHaveLength(3);
    expect(Object.keys(result.map.components)).toHaveLength(3);
    expect(result.map.mappings).toEqual(map.mappings);
    expect(result.designSystem).toEqual(designSystem);
  });
});
