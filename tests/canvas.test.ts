import { describe, expect, it } from 'vitest';
import {
  Canvas,
  PageSnapshot,
  addCard,
  addShot,
  boundsOf,
  cardList,
  cardSize,
  deleteCard,
  emptyCanvas,
  moveCard,
  normalizeCanvas,
  pictureHeight,
  removeShot,
  renameCard,
  summarize,
} from '../src/shared/canvas';

const snapshot = (url: string, capturedAt = 1): Omit<PageSnapshot, 'id'> => ({
  pageKey: url,
  url,
  title: url,
  capturedAt,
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
  return { canvas, add };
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

  it('hold multiple snapshots in capture order', () => {
    const { canvas, add } = setup();
    const card = add('Home');
    expect(card.shots).toEqual([]);
    addShot(canvas, card.id, snapshot('https://example.com/a', 5));
    const one = cardSize(canvas.cards[card.id]);
    addShot(canvas, card.id, snapshot('https://example.com/b', 6));
    const two = cardSize(canvas.cards[card.id]);
    expect(two.w).toBeGreaterThan(one.w);
    expect(two.h).toBe(one.h);
    expect(canvas.cards[card.id].shots.map((s) => s.url)).toEqual([
      'https://example.com/a',
      'https://example.com/b',
    ]);
    const removed = removeShot(canvas, card.id, canvas.cards[card.id].shots[0].id)!;
    expect(removed.url).toBe('https://example.com/a');
    expect(canvas.cards[card.id].shots).toHaveLength(1);
    expect(addShot(canvas, 'nope', snapshot('x')).ok).toBe(false);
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

  it('move, and grow with their pictures', () => {
    const { canvas, add } = setup();
    const card = add('Home');
    expect(moveCard(canvas, card.id, 12.4, -30.6)).toBe(true);
    expect(canvas.cards[card.id]).toMatchObject({ x: 12, y: -31 });
    expect(moveCard(canvas, card.id, NaN, 0)).toBe(false);

    const empty = cardSize(card);
    addShot(canvas, card.id, snapshot('https://example.com/'));
    expect(cardSize(canvas.cards[card.id]).h).toBeGreaterThan(empty.h);
    expect(pictureHeight(canvas.cards[card.id].shots[0])).toBe(760);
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

describe('summary and stored data', () => {
  it('summarize leaves out marks and pictures', () => {
    const { canvas, add } = setup();
    const card = add('Home');
    addShot(canvas, card.id, {
      ...snapshot('https://example.com/'),
      marks: [{ id: 'a', kind: 'area', name: 'Main', tag: 'main', rect: null, children: [] }],
    });
    const summary = summarize(canvas, 'main');
    expect(JSON.stringify(summary)).not.toContain('"marks"');
    expect(summary.cards[0].shots[0]).toMatchObject({ url: 'https://example.com/' });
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
          web: { ...snapshot('https://example.com/b'), id: 'web' },
        },
        a: {
          id: 'a',
          title: 'Home',
          createdAt: 1,
          mobile: { ...snapshot('https://m.example.com/'), id: 'mobile' },
        },
      },
    };
    const canvas: Canvas = normalizeCanvas(old);
    const cards = cardList(canvas);
    expect(cards.map((c) => c.title)).toEqual(['Home', 'Child']);
    expect(cards[0].shots[0]?.url).toBe('https://m.example.com/');
    expect(cards[1].shots[0]?.url).toBe('https://example.com/b');
    expect(cards.every((c) => !('parentId' in c))).toBe(true);
    expect(cards[1].x).toBeGreaterThan(cards[0].x);
    expect(normalizeCanvas(undefined).cards).toEqual({});
  });

  it('legacy web/mobile slots become shots with stable ids', () => {
    const canvas = normalizeCanvas({
      title: 'Legacy',
      updatedAt: 1,
      cards: {
        c1: {
          id: 'c1',
          title: 'Card',
          createdAt: 1,
          x: 0,
          y: 0,
          web: { ...snapshot('https://example.com/'), id: 'web' },
          mobile: { ...snapshot('https://m.example.com/'), place: { itemId: 'x' } },
        },
      },
    });
    const shots = canvas.cards.c1.shots;
    expect(shots.map((s) => s.id).sort()).toEqual(['mobile', 'web']);
    expect(shots.find((s) => s.id === 'web')?.url).toBe('https://example.com/');
  });

  it('current records come through unchanged', () => {
    const { canvas, add } = setup();
    add('A');
    addShot(canvas, cardList(canvas)[0].id, snapshot('https://example.com/'));
    moveCard(canvas, cardList(canvas)[0].id, 100, 200);
    const again = normalizeCanvas(JSON.parse(JSON.stringify(canvas)));
    expect(again).toEqual(canvas);
  });
});