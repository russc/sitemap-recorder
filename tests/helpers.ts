import type {
  ElementInput,
  MapElement,
  SiteMap,
  SnapshotInput,
  Ctx,
  PendingClick,
} from '../src/shared/types';
import {
  applySnapshot,
  ctxNodeId,
  elementIdOf,
  emptyMap,
  registerClick,
} from '../src/shared/sitemap';

export const ORIGIN = 'https://example.com';

export function el(label: string, href?: string, extra: Partial<ElementInput> = {}): ElementInput {
  return {
    fp: 'fp-' + label.toLowerCase().replace(/\W+/g, '-') + (href ? '-' + href : ''),
    tag: 'a',
    label,
    href: href ? ORIGIN + href : undefined,
    selectors: [{ type: 'css', value: `a.${label}` }],
    ...extra,
  };
}

/** A tiny user-session simulator that drives the same functions the service worker uses. */
export class Session {
  map: SiteMap;
  ctx: Ctx | null = null;
  pending: PendingClick | null = null;
  t = 1000;
  constructor(map = emptyMap(ORIGIN, 1)) {
    this.map = map;
  }
  /** user lands on a page state (typed URL / back / reload): no click involved */
  visit(path: string, elements: ElementInput[], opts: Partial<SnapshotInput> = {}) {
    this.t += 1000;
    const res = applySnapshot(
      this.map,
      { url: ORIGIN + path, title: path, elements, ts: this.t, ...opts },
      this.ctx,
      this.pending,
    );
    this.ctx = res.ctx;
    if (res.consumed || (res.ctxChanged && this.pending)) this.pending = null;
    return res;
  }
  /** user clicks `input`, then the page settles at `path` */
  clickTo(
    input: ElementInput,
    path: string,
    elements: ElementInput[],
    opts: Partial<SnapshotInput> = {},
  ) {
    this.t += 1000;
    const cid = ctxNodeId(this.ctx!);
    const e = registerClick(this.map, cid, input, this.t);
    this.pending = { elementId: e.id, fromCtxId: cid, ts: this.t, deadline: this.t + 3000 };
    return this.visit(path, elements, opts);
  }
  elementFor(nodeId: string, input: ElementInput): MapElement {
    return this.map.elements[elementIdOf(nodeId, input.fp)];
  }
}

/** Canonical form for comparing maps regardless of timestamps/hit counts. */
export function shape(map: SiteMap) {
  return {
    nodes: Object.keys(map.nodes).sort(),
    elements: Object.keys(map.elements).sort(),
    edges: Object.keys(map.edges).sort(),
  };
}
