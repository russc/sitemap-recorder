import { describe, expect, it } from 'vitest';
import {
  Ia,
  IaVersion,
  addNode,
  clearVersion,
  deleteNode,
  emptyIa,
  iaTree,
  layoutTree,
  renameNode,
  setParent,
  setVersion,
  shotKey,
  summarize,
} from '../src/shared/ia';

const version = (url: string): IaVersion => ({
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
  const ia = emptyIa('Shop', 1);
  let t = 1;
  const add = (title: string, parentId?: string) => {
    const r = addNode(ia, { title, parentId }, t++);
    if (!r.ok) throw new Error(r.error);
    return r.node;
  };
  return { ia, add };
}

describe('nodes', () => {
  it('needs a title and an existing parent', () => {
    const { ia } = setup();
    expect(addNode(ia, { title: '  ' }).ok).toBe(false);
    expect(addNode(ia, { title: 'A', parentId: 'nope' }).ok).toBe(false);
  });

  it('nests nodes, refuses cycles, and promotes children on delete', () => {
    const { ia, add } = setup();
    const home = add('Home');
    const products = add('Products', home.id);
    const detail = add('Detail', products.id);

    expect(setParent(ia, home.id, detail.id).ok).toBe(false);
    expect(setParent(ia, products.id, products.id).ok).toBe(false);

    const tree = iaTree(ia);
    expect(tree).toHaveLength(1);
    expect(tree[0].children[0].children[0].node.id).toBe(detail.id);

    expect(deleteNode(ia, products.id)?.title).toBe('Products');
    expect(ia.nodes[detail.id].parentId).toBe(home.id);
  });

  it('renames and moves to the top level', () => {
    const { ia, add } = setup();
    const a = add('A');
    const b = add('B', a.id);
    expect(renameNode(ia, b.id, ' Bee ')).toMatchObject({ ok: true });
    expect(ia.nodes[b.id].title).toBe('Bee');
    expect(renameNode(ia, b.id, '').ok).toBe(false);
    setParent(ia, b.id, undefined);
    expect(iaTree(ia)).toHaveLength(2);
  });
});

describe('versions', () => {
  it('web and mobile are optional and independent; filing again replaces', () => {
    const { ia, add } = setup();
    const node = add('Home');
    expect(node.web).toBeUndefined();
    expect(node.mobile).toBeUndefined();

    setVersion(ia, node.id, 'web', version('https://shop.com/'));
    setVersion(ia, node.id, 'mobile', version('https://m.shop.com/'));
    const again = setVersion(ia, node.id, 'web', version('https://shop.com/new'));
    expect(again).toMatchObject({ ok: true, replaced: { url: 'https://shop.com/' } });
    expect(ia.nodes[node.id].web?.url).toBe('https://shop.com/new');
    expect(ia.nodes[node.id].mobile?.url).toBe('https://m.shop.com/');

    expect(clearVersion(ia, node.id, 'mobile')).toBe(true);
    expect(clearVersion(ia, node.id, 'mobile')).toBe(false);
    expect(ia.nodes[node.id].mobile).toBeUndefined();
    expect(setVersion(ia, 'nope', 'web', version('x')).ok).toBe(false);
    expect(shotKey(node.id, 'web')).toBe(`${node.id}|web`);
  });

  it('the panel summary leaves out marks and pictures', () => {
    const { ia, add } = setup();
    const node = add('Home');
    setVersion(ia, node.id, 'web', version('https://shop.com/'));
    const summary = summarize(ia);
    expect(summary.title).toBe('Shop');
    expect(summary.nodes[0].web).toEqual({
      url: 'https://shop.com/',
      title: 'https://shop.com/',
      capturedAt: 1,
    });
    expect(summary.nodes[0].mobile).toBeUndefined();
    expect(JSON.stringify(summary)).not.toContain('marks');
  });
});

describe('canvas layout', () => {
  const sizeOf = (heights: Record<string, number>) => (node: { id: string }) => ({
    w: 100,
    h: heights[node.id] ?? 50,
  });

  function layout(ia: Ia, heights: Record<string, number> = {}) {
    return layoutTree(ia, { sizeOf: sizeOf(heights), colGap: 40, rowGap: 10 });
  }

  it('puts each depth in its own column, leaves stacked, parents centred beside children', () => {
    const { ia, add } = setup();
    const home = add('Home');
    const a = add('A', home.id);
    const b = add('B', home.id);
    const { positions, edges, width, height } = layout(ia);

    expect(positions.get(home.id)).toMatchObject({ x: 0 });
    expect(positions.get(a.id)).toMatchObject({ x: 140, y: 0 });
    expect(positions.get(b.id)).toMatchObject({ x: 140, y: 60 });
    // children span 0..110, so the 50 high parent sits at 30
    expect(positions.get(home.id)!.y).toBe(30);
    expect(edges).toEqual([
      { from: home.id, to: a.id },
      { from: home.id, to: b.id },
    ]);
    expect(width).toBe(240);
    expect(height).toBe(110);
  });

  it('never overlaps cards, even when a parent is taller than its children', () => {
    const { ia, add } = setup();
    const first = add('First');
    const kid = add('Kid', first.id);
    const second = add('Second');
    const { positions } = layout(ia, { [first.id]: 300, [kid.id]: 40, [second.id]: 50 });
    const a = positions.get(first.id)!;
    const b = positions.get(second.id)!;
    expect(a.y).toBe(0);
    expect(b.y).toBeGreaterThanOrEqual(a.y + a.h);
    expect(positions.get(kid.id)!.x).toBeGreaterThan(a.x + a.w);
  });

  it('is empty for an empty IA', () => {
    const { positions, width, height } = layout(emptyIa());
    expect(positions.size).toBe(0);
    expect([width, height]).toEqual([0, 0]);
  });
});
