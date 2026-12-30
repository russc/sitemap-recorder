import { describe, expect, it } from 'vitest';
import {
  Canvas,
  PageVersion,
  addCard,
  boundsOf,
  cardList,
  cardSize,
  clearVersion,
  deleteCard,
  editNav,
  emptyCanvas,
  moveCard,
  navLabel,
  navTitles,
  normalizeCanvas,
  renameCard,
  setPlace,
  setVersion,
  summarize,
} from '../src/shared/canvas';

const version = (url: string): PageVersion => ({
  pageKey: url,
  url,
  title: url,
  capturedAt: 1,
  width: 1000,
  height: 2000,
  scale: 2,
  marks: [],
});

function setup() {
  const canvas = emptyCanvas('Shop', 1);
  let t = 1;
  const add = (title: string) => {
    const r = addCard(canvas, { title }, t++);
    if (!r.ok) throw new Error(r.error);
    return r.card;
  };
  const nav = (platform: 'web' | 'mobile', title: string, parentId?: string) => {
    const r = editNav(canvas, platform, { add: { title, parentId } }, t++);
    if (!r.ok) throw new Error(r.error);
    return r.id!;
  };
  return { canvas, add, nav };
}

describe('cards', () => {
  it('need a name', () => {
    const { canvas, add } = setup();
    expect(addCard(canvas, { title: '  ' }).ok).toBe(false);
    const card = add('Home');
    expect(renameCard(canvas, card.id, '').ok).toBe(false);
    expect(renameCard(canvas, card.id, ' Landing ').ok).toBe(true);
    expect(canvas.cards[card.id].title).toBe('Landing');
  });

  it('keep a web and a mobile page apart, and either can be missing', () => {
    const { canvas, add } = setup();
    const card = add('Home');
    expect(card.web).toBeUndefined();
    setVersion(canvas, card.id, 'web', version('https://example.com/'), 5);
    expect(canvas.cards[card.id].web?.url).toBe('https://example.com/');
    expect(canvas.cards[card.id].mobile).toBeUndefined();

    setVersion(canvas, card.id, 'mobile', version('https://m.example.com/'), 6);
    const second = setVersion(canvas, card.id, 'web', version('https://example.com/new'), 7);
    expect(second.ok && second.replaced?.url).toBe('https://example.com/');
    expect(canvas.cards[card.id].mobile?.url).toBe('https://m.example.com/');

    expect(clearVersion(canvas, card.id, 'mobile')).toBe(true);
    expect(clearVersion(canvas, card.id, 'mobile')).toBe(false);
    expect(canvas.cards[card.id].web).toBeDefined();
    expect(setVersion(canvas, 'nope', 'web', version('x')).ok).toBe(false);
  });

  it('are placed beside the newest card, on a new row when full, never on top of another', () => {
    const { add } = setup();
    const cards = [add('A'), add('B'), add('C'), add('D')];
    const { w, h } = cardSize(cards[0]);
    expect(cards[0]).toMatchObject({ x: 0, y: 0 });
    expect(cards[1].x).toBeGreaterThanOrEqual(w);
    expect(cards[1].y).toBe(0);
    expect(cards[3]).toMatchObject({ x: 0 });
    expect(cards[3].y).toBeGreaterThanOrEqual(h);

    // a card sitting on the next free spot is stepped over
    const { canvas: c2, add: add2 } = setup();
    const one = add2('One');
    const two = add2('Two');
    const step = cardSize(one).w + 40;
    moveCard(c2, one.id, 2 * step, 0);
    expect(two.x).toBe(step);
    const three = addCard(c2, { title: 'Three' }, 60);
    expect(three.ok && three.card.x).toBe(3 * step);
    const boxes = cardList(c2).map((c) => ({ id: c.id, x: c.x, y: c.y, ...cardSize(c) }));
    for (const a of boxes) {
      for (const b of boxes) {
        if (a.id === b.id) continue;
        expect(a.x + a.w <= b.x || b.x + b.w <= a.x || a.y + a.h <= b.y || b.y + b.h <= a.y).toBe(
          true,
        );
      }
    }
  });

  it('move, and are measured by their pictures', () => {
    const { canvas, add } = setup();
    const card = add('Home');
    expect(moveCard(canvas, card.id, 12.4, -30.6)).toBe(true);
    expect(canvas.cards[card.id]).toMatchObject({ x: 12, y: -31 });
    expect(moveCard(canvas, card.id, NaN, 0)).toBe(false);
    expect(moveCard(canvas, 'nope', 0, 0)).toBe(false);

    const empty = cardSize(card);
    setVersion(canvas, card.id, 'web', version('https://example.com/'));
    // a 1000 x 2000 page on a 380 px wide slot is 760 px tall
    expect(cardSize(canvas.cards[card.id]).h).toBeGreaterThan(empty.h);
    const box = boundsOf([canvas.cards[card.id]])!;
    expect(box).toMatchObject({ x: 12, y: -31 });
    expect(boundsOf([])).toBeNull();
  });

  it('are removed on their own', () => {
    const { canvas, add } = setup();
    const a = add('A');
    add('B');
    expect(deleteCard(canvas, a.id)?.title).toBe('A');
    expect(deleteCard(canvas, a.id)).toBeUndefined();
    expect(cardList(canvas).map((c) => c.title)).toEqual(['B']);
  });
});

describe('navigation', () => {
  it('is separate for web and mobile, with top-level and secondary items', () => {
    const { canvas, nav } = setup();
    const shop = nav('web', 'Shop');
    const deals = nav('web', 'Deals', shop);
    const home = nav('mobile', 'Home');
    expect(canvas.nav.web.map((i) => i.title)).toEqual(['Shop']);
    expect(canvas.nav.web[0].children.map((c) => c.title)).toEqual(['Deals']);
    expect(canvas.nav.mobile.map((i) => i.title)).toEqual(['Home']);
    expect(canvas.nav.mobile[0].children).toEqual([]);

    expect(editNav(canvas, 'web', { add: { title: ' ' } }).ok).toBe(false);
    expect(editNav(canvas, 'web', { add: { title: 'X', parentId: home } }).ok).toBe(false);
    expect(editNav(canvas, 'web', { rename: { id: deals, title: 'Offers' } }).ok).toBe(true);
    expect(canvas.nav.web[0].children[0].title).toBe('Offers');
  });

  it('reorders siblings', () => {
    const { canvas, nav } = setup();
    const a = nav('web', 'A');
    nav('web', 'B');
    const c = nav('web', 'C');
    editNav(canvas, 'web', { move: { id: c, by: -1 } });
    expect(canvas.nav.web.map((i) => i.title)).toEqual(['A', 'C', 'B']);
    editNav(canvas, 'web', { move: { id: a, by: -1 } });
    expect(canvas.nav.web.map((i) => i.title)).toEqual(['A', 'C', 'B']);
  });

  it('gives each page a place in its own platform nav', () => {
    const { canvas, add, nav } = setup();
    const shop = nav('web', 'Shop');
    const deals = nav('web', 'Deals', shop);
    const tab = nav('mobile', 'Home');
    const card = add('Offers');
    setVersion(canvas, card.id, 'web', {
      ...version('https://example.com/'),
      place: { itemId: shop, childId: deals },
    });
    // a place from the other platform's nav does not exist here
    setVersion(canvas, card.id, 'mobile', {
      ...version('https://m.example.com/'),
      place: { itemId: shop },
    });
    expect(canvas.cards[card.id].mobile?.place).toBeUndefined();

    expect(navLabel(canvas.nav, 'web', canvas.cards[card.id].web?.place)).toBe('Shop › Deals');
    expect(navTitles(canvas.nav, 'web', canvas.cards[card.id].web?.place)).toEqual({
      item: 'Shop',
      child: 'Deals',
    });

    expect(setPlace(canvas, card.id, 'mobile', { itemId: tab }).ok).toBe(true);
    expect(navLabel(canvas.nav, 'mobile', canvas.cards[card.id].mobile?.place)).toBe('Home');
    expect(setPlace(canvas, card.id, 'mobile', { itemId: shop }).ok).toBe(false);
    expect(setPlace(canvas, card.id, 'mobile', undefined).ok).toBe(true);
    expect(canvas.cards[card.id].mobile?.place).toBeUndefined();
    expect(setPlace(canvas, add('Empty').id, 'web', { itemId: shop }).ok).toBe(false);
  });

  it('removing an item moves its pages up or off the nav', () => {
    const { canvas, add, nav } = setup();
    const shop = nav('web', 'Shop');
    const deals = nav('web', 'Deals', shop);
    const card = add('Offers');
    setVersion(canvas, card.id, 'web', {
      ...version('https://example.com/'),
      place: { itemId: shop, childId: deals },
    });

    editNav(canvas, 'web', { remove: { id: deals } });
    expect(canvas.cards[card.id].web?.place).toEqual({ itemId: shop });
    editNav(canvas, 'web', { remove: { id: shop } });
    expect(canvas.cards[card.id].web?.place).toBeUndefined();
    expect(canvas.nav.web).toEqual([]);
    expect(editNav(canvas, 'web', { remove: { id: shop } }).ok).toBe(false);
  });
});

describe('summary and stored data', () => {
  it('summarize leaves out marks and pictures', () => {
    const { canvas, add, nav } = setup();
    const shop = nav('web', 'Shop');
    const card = add('Home');
    setVersion(canvas, card.id, 'web', {
      ...version('https://example.com/'),
      marks: [{ id: 'a', kind: 'area', name: 'Main', tag: 'main', rect: null, children: [] }],
      place: { itemId: shop },
    });
    const summary = summarize(canvas, 'main');
    expect(JSON.stringify(summary)).not.toContain('"marks"');
    expect(summary.cards[0].web).toMatchObject({
      url: 'https://example.com/',
      place: { itemId: shop },
    });
    expect(summary.cards[0].mobile).toBeUndefined();
    expect(summary.nav.web[0].title).toBe('Shop');
  });

  it('old tree-shaped records become cards in a row, without the tree', () => {
    const old = {
      title: 'Old IA',
      updatedAt: 9,
      nodes: {
        b: {
          id: 'b',
          parentId: 'a',
          title: 'Child',
          createdAt: 2,
          web: version('https://example.com/b'),
        },
        a: { id: 'a', title: 'Home', createdAt: 1, mobile: version('https://m.example.com/') },
      },
    };
    const canvas: Canvas = normalizeCanvas(old);
    const cards = cardList(canvas);
    expect(cards.map((c) => c.title)).toEqual(['Home', 'Child']);
    expect(cards[1].web?.url).toBe('https://example.com/b');
    expect(cards[0].mobile?.url).toBe('https://m.example.com/');
    expect(cards.every((c) => !('parentId' in c))).toBe(true);
    expect(cards[1].x).toBeGreaterThan(cards[0].x);
    expect(canvas.nav).toEqual({ web: [], mobile: [] });
    expect(normalizeCanvas(undefined).cards).toEqual({});
  });

  it('current records come through unchanged', () => {
    const { canvas, add, nav } = setup();
    nav('mobile', 'Home');
    add('A');
    moveCard(canvas, cardList(canvas)[0].id, 100, 200);
    const again = normalizeCanvas(JSON.parse(JSON.stringify(canvas)));
    expect(again).toEqual(canvas);
  });
});
