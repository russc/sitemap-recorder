import { describe, expect, it } from 'vitest';
import { parseImport } from '../src/shared/import';
import { buildExportJson } from '../src/shared/export';
import { recordAccepted, suggest } from '../src/shared/learning';
import {
  addComponent,
  addPage,
  addProperty,
  buildCatalog,
  copyProperties,
  deleteProperty,
  emptyMap,
  nameSummaries,
  renameProperty,
  setVariant,
} from '../src/shared/sitemap';
import { ORIGIN, selectorsFor, signatureOf, url } from './helpers';

function setup() {
  const map = emptyMap(ORIGIN);
  const home = addPage(map, { url: url('/'), title: 'Home', name: 'Home' });
  if (!home.ok) throw new Error('setup failed');
  const add = (
    name: string,
    css: string,
    extra: { variant?: string; container?: boolean } = {},
  ) => {
    const r = addComponent(map, {
      pageId: home.page.id,
      name,
      tag: 'app-card',
      selectors: selectorsFor(css),
      signature: signatureOf(),
      ...extra,
    });
    if (!r.ok) throw new Error(r.error);
    return r.component;
  };
  return { map, add };
}

const image = { name: 'Image', type: 'image' as const, path: [0, 0], tag: 'img' };
const title = { name: 'Title', type: 'text' as const, path: [0, 1], tag: 'h3', text: 'Sneaker' };

describe('variant and container', () => {
  it('are stored on the component and trimmed', () => {
    const { add } = setup();
    const card = add('Card', 'main > app-card', { variant: '  Horizontal ', container: false });
    expect(card.variant).toBe('Horizontal');
    expect(card.container).toBeUndefined();
    expect(add('Grid', 'main > .grid', { container: true }).container).toBe(true);
  });

  it('picking the same element again updates variant and flag', () => {
    const { add } = setup();
    const first = add('Card', 'main > app-card', { variant: 'Vertical' });
    const second = add('Card', 'main > app-card', { variant: 'Horizontal', container: true });
    expect(second.id).toBe(first.id);
    expect(second).toMatchObject({ variant: 'Horizontal', container: true });
  });

  it('setVariant clears a blank variant', () => {
    const { map, add } = setup();
    const card = add('Card', 'main > app-card', { variant: 'A' });
    expect(setVariant(map, card.id, '  ')?.variant).toBeUndefined();
  });

  it('shows up in name summaries and the catalog', () => {
    const { map, add } = setup();
    add('Card', 'a', { variant: 'Vertical' });
    add('Card', 'b', { variant: 'Horizontal' });
    add('Card', 'c', { variant: 'Vertical' });
    expect(nameSummaries(map)[0].variants).toEqual(['Vertical', 'Horizontal']);
    const instances = buildCatalog(map, []).groups[0].instances;
    expect(instances.map((i) => i.variant)).toEqual(['Vertical', 'Horizontal', 'Vertical']);
  });
});

describe('properties', () => {
  it('adds, renames and deletes', () => {
    const { map, add } = setup();
    const card = add('Card', 'main > app-card');
    const added = addProperty(map, card.id, image);
    if (!added.ok) throw new Error(added.error);
    addProperty(map, card.id, title);
    expect(card.properties?.map((p) => p.name)).toEqual(['Image', 'Title']);

    const renamed = renameProperty(map, card.id, added.property.id, {
      name: 'Hero',
      type: 'image',
    });
    expect(renamed.ok).toBe(true);
    expect(card.properties?.[0].name).toBe('Hero');

    expect(deleteProperty(map, card.id, added.property.id)).toBe(true);
    expect(card.properties).toHaveLength(1);
    deleteProperty(map, card.id, card.properties![0].id);
    expect(card.properties).toBeUndefined();
  });

  it('labelling the same element again renames it instead of duplicating', () => {
    const { map, add } = setup();
    const card = add('Card', 'main > app-card');
    addProperty(map, card.id, image);
    addProperty(map, card.id, { ...image, name: 'Photo' });
    expect(card.properties).toHaveLength(1);
    expect(card.properties?.[0].name).toBe('Photo');
  });

  it('names are unique within a component, ignoring case', () => {
    const { map, add } = setup();
    const card = add('Card', 'main > app-card');
    addProperty(map, card.id, image);
    const clash = addProperty(map, card.id, { ...title, name: ' image ' });
    expect(clash.ok).toBe(false);
    expect(addProperty(map, card.id, { ...title, name: '' }).ok).toBe(false);
  });

  it('copies to look-alikes that have none, never over existing labels', () => {
    const { map, add } = setup();
    const source = add('Card', 'a');
    const empty = add('Card', 'b');
    const labelled = add('Card', 'c');
    addProperty(map, source.id, image);
    addProperty(map, labelled.id, title);

    const changed = copyProperties(map, source.id, [empty.id, labelled.id, source.id]);
    expect(changed).toEqual([empty.id]);
    expect(empty.properties?.[0]).toMatchObject({ name: 'Image', path: [0, 0] });
    expect(labelled.properties?.map((p) => p.name)).toEqual(['Title']);
    // a copy, not shared objects
    empty.properties![0].name = 'Changed';
    expect(source.properties![0].name).toBe('Image');
  });
});

describe('learning keeps the variant', () => {
  it('suggests the variant that went with the name', () => {
    const learned = recordAccepted([], signatureOf(), 'Card', 1, 'Horizontal');
    expect(suggest(learned, signatureOf())).toMatchObject({ name: 'Card', variant: 'Horizontal' });
  });
});

describe('export and import', () => {
  it('writes variant, container and properties and reads them back', () => {
    const { map, add } = setup();
    const card = add('Card', 'main > app-card', { variant: 'Horizontal' });
    add('Grid', 'main > .grid', { container: true });
    addProperty(map, card.id, image);

    const json = buildExportJson(map, []);
    expect(json.components[card.id]).toMatchObject({ variant: 'Horizontal' });
    expect(json.catalog[0].instances[0]).toMatchObject({ variant: 'Horizontal' });

    const result = parseImport(JSON.parse(JSON.stringify(json)), ORIGIN);
    if (!result.ok) throw new Error(result.error);
    const back = Object.values(result.map.components);
    expect(back.find((c) => c.name === 'Card')).toMatchObject({
      variant: 'Horizontal',
      properties: [{ name: 'Image', type: 'image', path: [0, 0] }],
    });
    expect(back.find((c) => c.name === 'Grid')?.container).toBe(true);
  });
});
