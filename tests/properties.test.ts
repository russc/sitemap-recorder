import { describe, expect, it } from 'vitest';
import {
  addComponent,
  addProperty,
  copyProperties,
  deleteProperty,
  emptyDoc,
  renameProperty,
  setContentArea,
} from '../src/shared/doc';
import { buildExportJson, numberParts } from '../src/shared/export';
import type { ExportItem } from '../src/shared/messages';
import { selectorsFor, signatureOf, url } from './helpers';

function setup() {
  const doc = emptyDoc(url('/shop'), 'Shop');
  const add = (
    name: string,
    css: string,
    extra: { parentId?: string; contentArea?: boolean } = {},
  ) => {
    const r = addComponent(doc, {
      name,
      tag: 'app-card',
      selectors: selectorsFor(css),
      signature: signatureOf(),
      ...extra,
    });
    if (!r.ok) throw new Error(r.error);
    return r.component;
  };
  return { doc, add };
}

const image = { name: 'Image', type: 'image' as const, path: [0, 0], tag: 'img' };
const title = { name: 'Title', type: 'text' as const, path: [0, 1], tag: 'h3', text: 'Sneaker' };

describe('parts', () => {
  it('labels an element, and labelling it again renames it', () => {
    const { doc, add } = setup();
    const card = add('Card', 'app-card');
    expect(addProperty(doc, card.id, image)).toMatchObject({ ok: true, created: true });
    expect(addProperty(doc, card.id, { ...image, name: 'Photo' })).toMatchObject({
      ok: true,
      created: false,
    });
    expect(doc.components[card.id].properties?.map((p) => p.name)).toEqual(['Photo']);
  });

  it('refuses a name another part already uses, and parts on a content area', () => {
    const { doc, add } = setup();
    const card = add('Card', 'app-card');
    addProperty(doc, card.id, image);
    expect(addProperty(doc, card.id, { ...title, name: ' image ' }).ok).toBe(false);
    const area = add('Main', 'main', { contentArea: true });
    expect(addProperty(doc, area.id, title).ok).toBe(false);
  });

  it('renames, deletes and copies to look-alikes that have no parts yet', () => {
    const { doc, add } = setup();
    const a = add('Card', 'a');
    const b = add('Card', 'b');
    const c = add('Card', 'c');
    addProperty(doc, a.id, image);
    addProperty(doc, a.id, title);
    addProperty(doc, c.id, image);

    const first = doc.components[a.id].properties![0];
    expect(renameProperty(doc, a.id, first.id, { name: 'Picture' }).ok).toBe(true);
    expect(copyProperties(doc, a.id, [b.id, c.id, a.id])).toEqual([b.id]);
    expect(doc.components[b.id].properties?.map((p) => p.name)).toEqual(['Picture', 'Title']);

    expect(deleteProperty(doc, b.id, doc.components[b.id].properties![0].id)).toBe(true);
    expect(doc.components[b.id].properties).toHaveLength(1);
  });

  it('are dropped when a component becomes a content area', () => {
    const { doc, add } = setup();
    const card = add('Card', 'app-card');
    addProperty(doc, card.id, image);
    setContentArea(doc, card.id, true);
    expect(doc.components[card.id].properties).toBeUndefined();
  });
});

describe('export', () => {
  it('numbers parts in tree order and builds the JSON tree', () => {
    const { doc, add } = setup();
    const area = add('Main', 'main', { contentArea: true });
    const card = add('Card', 'main > app-card', { parentId: area.id });
    const lone = add('Footer note', 'footer p');
    addProperty(doc, card.id, image);
    addProperty(doc, card.id, title);
    addProperty(doc, lone.id, title);

    expect(numberParts(doc).map((p) => [p.n, p.component.name, p.property.name])).toEqual([
      [1, 'Card', 'Image'],
      [2, 'Card', 'Title'],
      [3, 'Footer note', 'Title'],
    ]);

    const items: ExportItem[] = [
      { id: area.id, kind: 'area', name: 'Main', rect: { x: 0, y: 10, w: 500, h: 400 } },
      { id: card.id, kind: 'component', name: 'Card', rect: { x: 10, y: 20, w: 200, h: 100 } },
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
    expect(json.areas).toHaveLength(1);
    expect(json.areas[0].rect).toEqual({ x: 0, y: 10, w: 500, h: 400 });
    expect(json.areas[0].children[0]).toMatchObject({ kind: 'component', name: 'Card' });
    expect(json.areas[0].children[0].parts?.map((p) => [p.n, p.name, p.rect])).toEqual([
      [1, 'Image', null],
      [2, 'Title', null],
    ]);
    expect(json.components.map((c) => c.name)).toEqual(['Footer note']);
    expect(json.components[0].rect).toBeNull();
  });
});
