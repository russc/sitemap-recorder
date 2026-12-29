import { describe, expect, it } from 'vitest';
import {
  addComponent,
  addPage,
  buildCatalog,
  componentTree,
  deleteComponent,
  designSystemIdOf,
  emptyMap,
  nameSummaries,
  parseDesignSystem,
  renameComponent,
  renameName,
  setMapping,
  setParent,
} from '../src/shared/sitemap';
import { ORIGIN, selectorsFor, signatureOf, url } from './helpers';

function setup() {
  const map = emptyMap(ORIGIN);
  const home = addPage(map, { url: url('/'), title: 'Home', name: 'Home' });
  const about = addPage(map, { url: url('/about'), title: 'About', name: 'About' });
  if (!home.ok || !about.ok) throw new Error('setup failed');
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
  return { map, home: home.page, about: about.page, add };
}

describe('components', () => {
  it('picking the same element twice updates instead of duplicating', () => {
    const { map, home, add } = setup();
    const first = add(home.id, 'Card', 'main > app-card');
    const second = add(home.id, 'Product Card', 'main > app-card');
    expect(second.id).toBe(first.id);
    expect(Object.keys(map.components)).toHaveLength(1);
    expect(map.components[first.id].name).toBe('Product Card');
  });

  it('the same css path on another page is a different component', () => {
    const { map, home, about, add } = setup();
    add(home.id, 'Card', 'main > app-card');
    add(about.id, 'Card', 'main > app-card');
    expect(Object.keys(map.components)).toHaveLength(2);
  });

  it('needs an existing page and a name', () => {
    const { map } = setup();
    const input = { tag: 'x', selectors: selectorsFor('x'), signature: signatureOf() };
    expect(addComponent(map, { ...input, pageId: 'page|/nope', name: 'A' }).ok).toBe(false);
    expect(addComponent(map, { ...input, pageId: Object.keys(map.pages)[0], name: ' ' }).ok).toBe(
      false,
    );
  });

  it('nests components, refuses cycles and cross-page parents, promotes children on delete', () => {
    const { map, home, about, add } = setup();
    const list = add(home.id, 'List', 'ul');
    const row = add(home.id, 'Row', 'ul > li', list.id);
    const cell = add(home.id, 'Cell', 'ul > li > b', row.id);
    const other = add(about.id, 'Other', 'p');

    expect(setParent(map, list.id, cell.id).ok).toBe(false);
    expect(setParent(map, row.id, other.id).ok).toBe(false);

    const tree = componentTree(map, home.id);
    expect(tree).toHaveLength(1);
    expect(tree[0].children[0].children[0].component.id).toBe(cell.id);

    deleteComponent(map, row.id);
    expect(map.components[cell.id].parentId).toBe(list.id);
  });

  it('renames one component or a name everywhere, carrying the mapping', () => {
    const { map, home, about, add } = setup();
    const a = add(home.id, 'Card', 'a');
    add(about.id, 'card', 'b');
    setMapping(map, 'Card', 'ds-card');

    expect(renameComponent(map, a.id, 'Hero Card')).toMatchObject({
      ok: true,
      previousName: 'Card',
    });
    expect(renameName(map, 'card', 'Teaser')).toBe(1);
    expect(
      Object.values(map.components)
        .map((c) => c.name)
        .sort(),
    ).toEqual(['Hero Card', 'Teaser']);
    expect(map.mappings['teaser']).toBe('ds-card');
    expect(map.mappings['card']).toBeUndefined();
  });
});

describe('mapping and catalog', () => {
  it('maps by name, lets one instance override, and builds a catalog', () => {
    const { map, home, about, add } = setup();
    const a = add(home.id, 'Product Card', 'a');
    const b = add(about.id, 'product  card', 'b');
    const c = add(about.id, 'Weird Thing', 'c');
    const ds = parseDesignSystem('name,category\nCard,Content\nButton,Actions');

    setMapping(map, 'Product Card', 'card');
    expect(designSystemIdOf(map, a)).toBe('card');
    expect(designSystemIdOf(map, b)).toBe('card');
    expect(designSystemIdOf(map, c)).toBeNull();

    map.components[b.id].designSystemId = 'button';
    expect(designSystemIdOf(map, map.components[b.id])).toBe('button');

    const catalog = buildCatalog(map, ds);
    expect(catalog.groups.map((g) => [g.designSystemId, g.instances.length])).toEqual([
      ['button', 1],
      ['card', 1],
      [null, 1],
    ]);
    expect(catalog.unused).toEqual([]);
    expect(nameSummaries(map).find((n) => n.key === 'product card')).toMatchObject({
      count: 2,
      pages: 2,
    });
  });

  it('parses design-system lists from json and csv', () => {
    expect(parseDesignSystem('["Card","Button"]').map((c) => c.id)).toEqual(['card', 'button']);
    expect(parseDesignSystem('{"components":[{"id":"x","name":"Tabs","category":"Nav"}]}')).toEqual(
      [{ id: 'x', name: 'Tabs', category: 'Nav', description: undefined }],
    );
    expect(parseDesignSystem('Card,Content,A card\nCard,Dup').map((c) => c.name)).toEqual(['Card']);
  });
});
