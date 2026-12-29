import { describe, expect, it } from 'vitest';
import {
  addComponent,
  addPage,
  applyRules,
  childPages,
  deletePage,
  emptyMap,
  findPageByUrl,
  movePage,
  pageIdFor,
  repointPage,
  setRoot,
  updatePage,
} from '../src/shared/sitemap';
import { ORIGIN, selectorsFor, signatureOf, url } from './helpers';

function add(map: ReturnType<typeof emptyMap>, path: string, name: string, parentId?: string) {
  const result = addPage(map, { url: url(path), title: name + ' title', name, parentId });
  if (!result.ok) throw new Error(result.error);
  return result.page;
}

describe('adding pages', () => {
  it('stores name and url separately and is idempotent per route', () => {
    const map = emptyMap(ORIGIN);
    const home = add(map, '/', 'Home');
    expect(home.name).toBe('Home');
    expect(home.url).toBe(url('/'));
    expect(home.title).toBe('Home title');
    expect(home.id).toBe(pageIdFor('/'));

    const again = addPage(map, { url: url('/?utm_source=x'), title: 't', name: 'Other name' });
    expect(again).toMatchObject({ ok: true, created: false });
    expect(Object.keys(map.pages)).toHaveLength(1);
    expect(map.pages[home.id].name).toBe('Home');
  });

  it('requires a name and rejects duplicate sibling names', () => {
    const map = emptyMap(ORIGIN);
    expect(addPage(map, { url: url('/'), title: '', name: '  ' })).toMatchObject({ ok: false });
    const home = add(map, '/', 'Home');
    add(map, '/a', 'Alpha', home.id);
    const clash = addPage(map, { url: url('/b'), title: '', name: 'alpha', parentId: home.id });
    expect(clash.ok).toBe(false);
    // the same name under a different parent is fine
    expect(addPage(map, { url: url('/b'), title: '', name: 'Alpha' }).ok).toBe(true);
  });

  it('places pages at a position and keeps order contiguous', () => {
    const map = emptyMap(ORIGIN);
    const home = add(map, '/', 'Home');
    add(map, '/a', 'A', home.id);
    add(map, '/b', 'B', home.id);
    addPage(map, { url: url('/c'), title: '', name: 'C', parentId: home.id, position: 1 });
    expect(childPages(map, home.id).map((p) => [p.name, p.order])).toEqual([
      ['A', 0],
      ['C', 1],
      ['B', 2],
    ]);
  });

  it('overlays need a parent page and are identified by page and name', () => {
    const map = emptyMap(ORIGIN);
    const home = add(map, '/', 'Home');
    expect(addPage(map, { url: url('/'), title: '', name: 'Help', kind: 'overlay' }).ok).toBe(
      false,
    );
    const result = addPage(map, {
      url: url('/'),
      title: '',
      name: 'Help',
      kind: 'overlay',
      parentId: home.id,
    });
    expect(result).toMatchObject({ ok: true, created: true });
    const again = addPage(map, {
      url: url('/'),
      title: '',
      name: 'help',
      kind: 'overlay',
      parentId: home.id,
    });
    expect(again).toMatchObject({ ok: true, created: false });
    expect(findPageByUrl(map, url('/'))?.id).toBe(home.id);
  });
});

describe('editing and moving', () => {
  it('renames without touching the url', () => {
    const map = emptyMap(ORIGIN);
    const home = add(map, '/', 'Home');
    expect(updatePage(map, home.id, { name: 'Start' }).ok).toBe(true);
    expect(map.pages[home.id]).toMatchObject({ name: 'Start', url: url('/') });
  });

  it('moves pages, reorders siblings and refuses cycles', () => {
    const map = emptyMap(ORIGIN);
    const home = add(map, '/', 'Home');
    const a = add(map, '/a', 'A', home.id);
    const b = add(map, '/b', 'B', home.id);
    const c = add(map, '/c', 'C', a.id);

    expect(movePage(map, home.id, c.id).ok).toBe(false);
    expect(movePage(map, a.id, a.id).ok).toBe(false);

    expect(movePage(map, b.id, home.id, 0).ok).toBe(true);
    expect(childPages(map, home.id).map((p) => p.name)).toEqual(['B', 'A']);

    expect(movePage(map, c.id, b.id).ok).toBe(true);
    expect(childPages(map, a.id)).toHaveLength(0);
    expect(childPages(map, b.id).map((p) => p.name)).toEqual(['C']);
  });

  it('setRoot puts the page on top and the old top-level pages below it', () => {
    const map = emptyMap(ORIGIN);
    const a = add(map, '/a', 'A');
    const b = add(map, '/b', 'B');
    expect(setRoot(map, b.id).ok).toBe(true);
    expect(map.pages[b.id].parentId).toBeUndefined();
    expect(map.pages[a.id].parentId).toBe(b.id);
    expect(map.rootId).toBe(b.id);
  });
});

describe('deleting', () => {
  function build() {
    const map = emptyMap(ORIGIN);
    const home = add(map, '/', 'Home');
    const a = add(map, '/a', 'A', home.id);
    const a1 = add(map, '/a1', 'A1', a.id);
    const b = add(map, '/b', 'B', home.id);
    addComponent(map, {
      pageId: a.id,
      name: 'Card',
      tag: 'x',
      selectors: selectorsFor('x'),
      signature: signatureOf(),
    });
    return { map, home, a, a1, b };
  }

  it('cascade removes the subtree and its components', () => {
    const { map, a, a1 } = build();
    const result = deletePage(map, a.id, 'cascade');
    expect(result.ok).toBe(true);
    expect(map.pages[a.id]).toBeUndefined();
    expect(map.pages[a1.id]).toBeUndefined();
    expect(Object.keys(map.components)).toHaveLength(0);
  });

  it('promote moves children up in place', () => {
    const { map, home, a, a1 } = build();
    expect(deletePage(map, a.id, 'promote').ok).toBe(true);
    expect(map.pages[a1.id].parentId).toBe(home.id);
    expect(childPages(map, home.id).map((p) => p.name)).toEqual(['A1', 'B']);
    expect(Object.keys(map.components)).toHaveLength(0);
  });
});

describe('url changes and rules', () => {
  it('repointing keeps name, children and components', () => {
    const map = emptyMap(ORIGIN);
    const home = add(map, '/', 'Home');
    const item = add(map, '/item/3', 'Item', home.id);
    const child = add(map, '/item/3/reviews', 'Reviews', item.id);
    const added = addComponent(map, {
      pageId: item.id,
      name: 'Gallery',
      tag: 'x',
      selectors: selectorsFor('main > x'),
      signature: signatureOf(),
    });
    expect(added.ok).toBe(true);

    const oldId = item.id;
    expect(repointPage(map, oldId, url('/item/7'), 'Item 7').ok).toBe(true);
    const moved = map.pages[pageIdFor('/item/7')];
    expect(moved).toMatchObject({ name: 'Item', url: url('/item/7'), title: 'Item 7' });
    expect(map.pages[oldId]).toBeUndefined();
    expect(map.pages[child.id].parentId).toBe(moved.id);
    expect(Object.values(map.components).every((c) => c.pageId === moved.id)).toBe(true);
    expect(Object.values(map.components)).toHaveLength(1);
  });

  it('refuses to repoint onto a route that already exists', () => {
    const map = emptyMap(ORIGIN);
    const a = add(map, '/a', 'A');
    add(map, '/b', 'B');
    expect(repointPage(map, a.id, url('/b')).ok).toBe(false);
  });

  it('applying a template merges pages that now share a route', () => {
    const map = emptyMap(ORIGIN);
    const home = add(map, '/', 'Home');
    const one = add(map, '/item/1', 'Item 1', home.id);
    const two = add(map, '/item/2', 'Item 2', home.id);
    add(map, '/item/2/specs', 'Specs', two.id);
    for (const [page, css] of [
      [one, 'a'],
      [two, 'b'],
    ] as const) {
      addComponent(map, {
        pageId: page.id,
        name: 'Gallery',
        tag: 'x',
        selectors: selectorsFor(css),
        signature: signatureOf(),
      });
    }

    applyRules(map, { ...map.rules, templates: ['/item/:id'] });
    const merged = map.pages[pageIdFor('/item/:id')];
    expect(merged).toBeTruthy();
    expect(Object.values(map.pages).filter((p) => p.route === '/item/:id')).toHaveLength(1);
    expect(Object.values(map.components).map((c) => c.pageId)).toEqual([merged.id, merged.id]);
    expect(childPages(map, home.id)).toHaveLength(1);
    const specs = Object.values(map.pages).find((p) => p.name === 'Specs')!;
    expect(specs.parentId).toBe(merged.id);
  });
});
