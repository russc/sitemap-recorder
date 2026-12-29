import { describe, expect, it } from 'vitest';
import { V1Map, isV1Map, migrateV1 } from '../src/shared/migrate';
import { childPages } from '../src/shared/sitemap';

const v1: V1Map = {
  origin: 'https://example.com',
  rootId: 'page|/',
  nodes: {
    'page|/': {
      id: 'page|/',
      kind: 'page',
      route: '/',
      url: 'https://example.com/',
      title: 'Home',
    },
    'page|/a': {
      id: 'page|/a',
      kind: 'page',
      route: '/a',
      url: 'https://example.com/a',
      title: 'A',
    },
    'page|/a/b': {
      id: 'page|/a/b',
      kind: 'page',
      route: '/a/b',
      url: 'https://example.com/a/b',
      title: 'B',
      name: 'Deep page',
    },
    'page|/lonely': {
      id: 'page|/lonely',
      kind: 'page',
      route: '/lonely',
      url: 'https://example.com/lonely',
      title: 'Lonely',
    },
    'overlay|page|/|help|x': {
      id: 'overlay|page|/|help|x',
      kind: 'overlay',
      route: '/',
      url: 'https://example.com/',
      title: 'Help',
      parentId: 'page|/',
    },
  },
  edges: {
    e1: { from: 'page|/', to: 'page|/a', outcome: 'navigates' },
    e2: { from: 'page|/a', to: 'page|/a/b', outcome: 'navigates' },
    e3: { from: 'page|/a/b', to: 'page|/', outcome: 'navigates' },
    e4: { from: 'page|/', to: 'overlay|page|/|help|x', outcome: 'opensOverlay' },
  },
};

describe('migrating schema 1', () => {
  it('detects old maps', () => {
    expect(isV1Map(v1)).toBe(true);
    expect(isV1Map(migrateV1(v1))).toBe(false);
  });

  it('keeps pages, builds a spanning tree from navigation edges and attaches overlays', () => {
    const map = migrateV1(v1);
    expect(map.schemaVersion).toBe(2);
    expect(map.pages['page|/'].parentId).toBeUndefined();
    expect(map.pages['page|/a'].parentId).toBe('page|/');
    expect(map.pages['page|/a/b']).toMatchObject({ parentId: 'page|/a', name: 'Deep page' });
    expect(map.pages['page|/lonely'].parentId).toBeUndefined();
    const overlay = Object.values(map.pages).find((p) => p.kind === 'overlay')!;
    expect(overlay).toMatchObject({ parentId: 'page|/', name: 'Help' });
    expect(childPages(map, 'page|/').map((p) => p.name)).toContain('Help');
    expect(map.rootId).toBe('page|/');
    expect(map.components).toEqual({});
  });
});
