import { describe, expect, it } from 'vitest';
import {
  buildIndex,
  contextCoverage,
  deleteNode,
  elementStatus,
  mergeMaps,
  mergeNodes,
  nodeCoverage,
  pageNodeId,
  rekey,
  resolveNoop,
  siteCoverage,
  unvisitedTargets,
} from '../src/shared/sitemap';
import { buildTree } from '../src/shared/tree';
import { DEFAULT_RULES } from '../src/shared/types';
import { ORIGIN, Session, el, shape } from './helpers';

const A = el('Products', '/a');
const B = el('Contact', '/b');
const MENU = el('Menu');
const TO_B = el('To contact', '/b');
const HOME_LINK = el('Home', '/');

const HOME = [A, B, MENU];
const PAGE_A = [HOME_LINK, TO_B];
const PAGE_B = [HOME_LINK];

type Move = { from: string; fromEls: typeof HOME; click: typeof A; to: string; toEls: typeof HOME };
const MOVES: Move[] = [
  { from: '/', fromEls: HOME, click: A, to: '/a', toEls: PAGE_A },
  { from: '/', fromEls: HOME, click: B, to: '/b', toEls: PAGE_B },
  { from: '/a', fromEls: PAGE_A, click: TO_B, to: '/b', toEls: PAGE_B },
  { from: '/a', fromEls: PAGE_A, click: HOME_LINK, to: '/', toEls: HOME },
  { from: '/b', fromEls: PAGE_B, click: HOME_LINK, to: '/', toEls: HOME },
];

function play(session: Session, moves: Move[]) {
  for (const m of moves) {
    // user is wherever they are; if not on `from`, they navigate there directly (typed URL / back)
    const here = session.ctx ? session.map.nodes[session.ctx.pageId]?.route : null;
    if (here !== m.from) session.visit(m.from, m.fromEls);
    session.clickTo(m.click, m.to, m.toEls);
  }
}

function seededShuffle<T>(arr: T[], seed: number): T[] {
  const a = [...arr];
  let s = seed;
  for (let i = a.length - 1; i > 0; i--) {
    s = (s * 1664525 + 1013904223) % 4294967296;
    const j = s % (i + 1);
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

describe('idempotent site map', () => {
  const baseline = new Session();
  baseline.visit('/', HOME);
  play(baseline, MOVES);

  it('records each page, element and link exactly once', () => {
    const s = shape(baseline.map);
    expect(s.nodes).toEqual(['page|/', 'page|/a', 'page|/b']);
    expect(s.edges).toHaveLength(5);
    // 3 home + 2 on /a + 1 on /b
    expect(s.elements).toHaveLength(6);
  });

  it('random, repeated click-throughs never duplicate anything', () => {
    for (const seed of [1, 2, 3, 4, 5]) {
      const s = new Session();
      s.visit('/', HOME);
      const order = seededShuffle([...MOVES, ...MOVES, ...MOVES, ...MOVES], seed);
      // make sure every move is exercised at least once, in random order, plus extra repeats
      play(s, order);
      expect(shape(s.map)).toEqual(shape(baseline.map));
    }
  });

  it('known links only bump hit counts and report "Known link"', () => {
    const s = new Session();
    s.visit('/', HOME);
    const first = s.clickTo(A, '/a', PAGE_A);
    expect(first.changes.map((c) => c.kind)).toContain('newEdge');
    expect(first.changes.map((c) => c.kind)).toContain('newPage');
    s.visit('/', HOME);
    const again = s.clickTo(A, '/a', PAGE_A);
    expect(again.changes.map((c) => c.kind)).toContain('knownEdge');
    expect(again.changes.map((c) => c.kind)).not.toContain('newEdge');
    expect(again.newNodes).toHaveLength(0);
    const edge = Object.values(s.map.edges)[0];
    expect(edge.hits).toBe(2);
  });

  it('back / forward / typed URLs never create edges', () => {
    const s = new Session();
    s.visit('/', HOME);
    s.visit('/a', PAGE_A);
    s.visit('/b', PAGE_B);
    s.visit('/', HOME);
    expect(Object.keys(s.map.edges)).toHaveLength(0);
    expect(Object.keys(s.map.nodes)).toHaveLength(3);
  });

  it('a click that changes nothing becomes a noop, not an edge', () => {
    const s = new Session();
    s.visit('/', HOME);
    const e = s.clickTo(MENU, '/', HOME); // same state settles again
    expect(Object.keys(s.map.edges)).toHaveLength(0);
    expect(e.consumed).toBe(false);
    resolveNoop(s.map, s.pending!.elementId);
    const idx = buildIndex(s.map);
    expect(elementStatus(s.elementFor('page|/', MENU), idx).status).toBe('noop');
  });
});

describe('overlays', () => {
  it('overlay is a child node with its own elements and an opensOverlay edge', () => {
    const s = new Session();
    s.visit('/', HOME);
    const CLOSE = el('Close');
    const r = s.clickTo(MENU, '/', [CLOSE, el('Terms', '/terms')], {
      overlay: { sig: 'ion-modal|app-menu|Menu', tag: 'ion-modal', title: 'Menu' },
    });
    const ovId = r.ctx.overlayId!;
    expect(ovId).toBeTruthy();
    expect(s.map.nodes[ovId].parentId).toBe('page|/');
    expect(Object.values(s.map.edges)[0].outcome).toBe('opensOverlay');
    expect(Object.values(s.map.elements).filter((e) => e.nodeId === ovId)).toHaveLength(2);
    // closing returns to the page: edge overlay -> page
    const back = s.clickTo(CLOSE, '/', HOME);
    expect(back.changes.some((c) => c.kind === 'newEdge')).toBe(true);
    expect(Object.values(s.map.edges).find((e) => e.from === ovId)!.outcome).toBe('closesOverlay');
  });
});

describe('coverage', () => {
  it('tracks unseen vs covered and inherits coverage for shared chrome', () => {
    const s = new Session();
    const NAV = el('Settings', '/settings');
    s.visit('/', [A, NAV]);
    s.clickTo(A, '/a', [NAV, HOME_LINK]);
    s.clickTo(HOME_LINK, '/', [A, NAV]);
    s.visit('/b', [NAV]);
    s.visit('/c', [NAV]);
    // NAV was never clicked anywhere -> unseen on all pages
    let idx = buildIndex(s.map);
    expect(elementStatus(s.elementFor('page|/b', NAV), idx).status).toBe('unseen');
    // click it once on /c
    s.clickTo(NAV, '/settings', [HOME_LINK]);
    idx = buildIndex(s.map);
    expect(elementStatus(s.elementFor('page|/c', NAV), idx).status).toBe('covered');
    // inherited on the other pages (shared on >= 3 nodes)
    const inh = elementStatus(s.elementFor('page|/b', NAV), idx);
    expect(inh).toEqual({ status: 'covered', inherited: true });
    const cov = contextCoverage(s.map, { pageId: 'page|/b' }, idx);
    expect(cov.entries[NAV.fp].inherited).toBe(true);
    expect(cov.unseen).toBe(0);
  });

  it('ignored elements are excluded from totals and site coverage sums nodes', () => {
    const s = new Session();
    s.visit('/', HOME);
    s.clickTo(A, '/a', PAGE_A);
    s.map.elements[`page|/#${B.fp}`].ignored = true;
    const idx = buildIndex(s.map);
    const home = nodeCoverage(s.map, 'page|/', idx);
    expect(home).toMatchObject({ total: 2, resolved: 1, unseen: 1, ignored: 1 });
    expect(siteCoverage(s.map, idx).total).toBeGreaterThan(home.total);
  });

  it('lists links whose destination was never visited', () => {
    const s = new Session();
    s.visit('/', HOME);
    s.clickTo(A, '/a', PAGE_A);
    const targets = unvisitedTargets(s.map).map((t) => t.route);
    expect(targets).toEqual(['/b']);
    s.visit('/b', PAGE_B);
    expect(unvisitedTargets(s.map)).toHaveLength(0);
  });
});

describe('re-keying, merging and import', () => {
  it('retroactively collapses routes when a template rule is added', () => {
    const s = new Session();
    const I1 = el('Item one', '/item/1');
    const I2 = el('Item two', '/item/2');
    s.visit('/list', [I1, I2]);
    s.clickTo(I1, '/item/1', [HOME_LINK]);
    s.visit('/list', [I1, I2]);
    s.clickTo(I2, '/item/2', [HOME_LINK]);
    expect(Object.keys(s.map.nodes).sort()).toEqual(['page|/item/1', 'page|/item/2', 'page|/list']);
    const rekeyed = rekey(s.map, { ...DEFAULT_RULES, templates: ['/item/:id'] });
    expect(Object.keys(rekeyed.nodes).sort()).toEqual(['page|/item/:id', 'page|/list']);
    // the two "Home" link elements on the merged node collapse into one
    expect(
      Object.values(rekeyed.elements).filter((e) => e.nodeId === 'page|/item/:id'),
    ).toHaveLength(1);
    // both list links still lead to the merged node
    expect(Object.values(rekeyed.edges).filter((e) => e.to === 'page|/item/:id')).toHaveLength(2);
  });

  it('merging a map with itself (import) changes nothing structural', () => {
    const s = new Session();
    s.visit('/', HOME);
    play(s, MOVES);
    const merged = mergeMaps(s.map, JSON.parse(JSON.stringify(s.map)));
    expect(shape(merged)).toEqual(shape(s.map));
  });

  it('importing fills only what is missing', () => {
    const a = new Session();
    a.visit('/', HOME);
    a.clickTo(A, '/a', PAGE_A);
    const b = new Session();
    b.visit('/', HOME);
    b.clickTo(B, '/b', PAGE_B);
    const merged = mergeMaps(a.map, b.map);
    expect(Object.keys(merged.nodes).sort()).toEqual(['page|/', 'page|/a', 'page|/b']);
    expect(Object.keys(merged.edges)).toHaveLength(2);
  });

  it('manual page merges survive re-keying (alias)', () => {
    const s = new Session();
    s.visit('/', HOME);
    s.clickTo(A, '/a', PAGE_A);
    s.visit('/', HOME);
    s.clickTo(B, '/b', PAGE_B);
    const merged = mergeNodes(s.map, pageNodeId('/b'), pageNodeId('/a'));
    expect(merged.nodes['page|/b']).toBeUndefined();
    const again = rekey(merged, { ...merged.rules, ignoreQuery: true });
    expect(again.nodes['page|/b']).toBeUndefined();
    expect(again.nodes['page|/a']).toBeDefined();
  });

  it('deleting a node removes its elements and edges', () => {
    const s = new Session();
    s.visit('/', HOME);
    s.clickTo(A, '/a', PAGE_A);
    deleteNode(s.map, 'page|/a');
    expect(Object.keys(s.map.nodes)).toEqual(['page|/']);
    expect(Object.keys(s.map.edges)).toHaveLength(0);
    expect(Object.values(s.map.elements).every((e) => e.nodeId === 'page|/')).toBe(true);
  });
});

describe('spanning tree', () => {
  it('uses first discovery as the tree and the rest as cross links', () => {
    const s = new Session();
    s.visit('/', HOME);
    play(s, MOVES);
    const { root, crossLinks } = buildTree(s.map, { includeGhosts: false });
    expect(root.id).toBe('page|/');
    expect(root.children.map((c) => c.id).sort()).toEqual(['page|/a', 'page|/b']);
    const keys = crossLinks.map((c) => `${c.from}->${c.to}`).sort();
    expect(keys).toEqual(['page|/a->page|/', 'page|/a->page|/b', 'page|/b->page|/']);
    expect(crossLinks.find((c) => c.from === 'page|/a' && c.to === 'page|/')!.back).toBe(true);
    expect(crossLinks.find((c) => c.from === 'page|/a' && c.to === 'page|/b')!.back).toBe(false);
  });

  it('adds ghost nodes for linked-but-unvisited pages and a virtual root for disconnected pages', () => {
    const s = new Session();
    s.visit('/', HOME);
    s.clickTo(A, '/a', PAGE_A);
    s.visit('/lonely', []);
    const t = buildTree(s.map);
    expect(t.root.kind).toBe('root');
    const ids: string[] = [];
    const walk = (n: typeof t.root) => {
      ids.push(n.id);
      n.children.forEach(walk);
    };
    walk(t.root);
    expect(ids).toContain('ghost|/b');
    expect(ids).toContain('page|/lonely');
    expect(t.unreachableCount).toBe(1);
    expect(ORIGIN).toBe('https://example.com');
  });
});
