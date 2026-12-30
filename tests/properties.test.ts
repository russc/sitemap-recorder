import { describe, expect, it } from 'vitest';
import { addComponent, emptyDoc } from '../src/shared/doc';
import { buildExportJson } from '../src/shared/export';
import { KINDS, KIND_ORDER } from '../src/shared/kinds';
import type { ExportItem } from '../src/shared/messages';
import type { ElementKind } from '../src/shared/types';
import { selectorsFor, signatureOf, url } from './helpers';

function setup() {
  const doc = emptyDoc(url('/shop'), 'Shop');
  const add = (
    name: string,
    css: string,
    kind: ElementKind,
    parentId?: string,
    variant?: string,
  ) => {
    const r = addComponent(doc, {
      name,
      kind,
      variant,
      tag: 'div',
      selectors: selectorsFor(css),
      signature: signatureOf(),
      parentId,
    });
    if (!r.ok) throw new Error(r.error);
    return r.component;
  };
  return { doc, add };
}

describe('kinds', () => {
  it('each has its own colour and icon', () => {
    expect(KIND_ORDER).toEqual(['area', 'component', 'property']);
    expect(new Set(KIND_ORDER.map((k) => KINDS[k].color)).size).toBe(3);
    expect(new Set(KIND_ORDER.map((k) => KINDS[k].icon)).size).toBe(3);
  });
});

describe('export json', () => {
  it('is one tree of areas, components and properties with their rectangles', () => {
    const { doc, add } = setup();
    const area = add('Main', 'main', 'area');
    const card = add('Card', 'main > .card', 'component', area.id, 'Horizontal');
    const title = add('Title', 'main > .card > h3', 'property', card.id);
    add('Footer note', 'footer p', 'property');

    const items: ExportItem[] = [
      { id: area.id, kind: 'area', name: 'Main', rect: { x: 0, y: 10, w: 500, h: 400 } },
      { id: card.id, kind: 'component', name: 'Card', rect: { x: 10, y: 20, w: 200, h: 100 } },
      { id: title.id, kind: 'property', name: 'Title', rect: { x: 12, y: 24, w: 80, h: 20 } },
    ];
    const json = buildExportJson(doc, items, {
      exportedAt: '2026-12-30T00:00:00.000Z',
      screenshot: 'shop.png',
      width: 1200,
      height: 3000,
      scale: 2,
    });

    expect(json.page).toMatchObject({ url: url('/shop'), width: 1200, height: 3000, scale: 2 });
    expect(json.screenshot).toBe('shop.png');
    expect(json.elements.map((e) => [e.kind, e.name])).toEqual([
      ['area', 'Main'],
      ['property', 'Footer note'],
    ]);
    const [main] = json.elements;
    expect(main.rect).toEqual({ x: 0, y: 10, w: 500, h: 400 });
    expect(main.children[0]).toMatchObject({
      kind: 'component',
      name: 'Card',
      variant: 'Horizontal',
    });
    expect(main.children[0].children[0]).toMatchObject({ kind: 'property', name: 'Title' });
    expect(main.children[0].children[0].rect).toEqual({ x: 12, y: 24, w: 80, h: 20 });
    expect(json.elements[1].rect).toBeNull();
  });
});
