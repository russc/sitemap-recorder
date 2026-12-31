import { describe, expect, it } from 'vitest';
import { parseComponentCatalog } from '../src/shared/catalog';
import { alignCatalogPropertyChildren, applyCatalogNesting } from '../src/shared/catalog-nest';
import { addComponent, emptyDoc, setParent } from '../src/shared/doc';
import { signatureOf } from './helpers';

describe('catalog nesting', () => {
  const catalog = parseComponentCatalog({
    blocks: [{ label: 'Product Card', props: ['heading', 'price', 'image'] }],
  });
  if (!catalog.ok) throw new Error('fixture');

  it('turns child marks matching catalog props into properties', () => {
    const doc = emptyDoc('https://example.com/');
    const sig = signatureOf();
    const card = addComponent(doc, {
      name: 'Product Card',
      kind: 'component',
      tag: 'div',
      selectors: [{ type: 'css', value: '.card' }],
      signature: sig,
    });
    const title = addComponent(doc, {
      name: 'heading',
      kind: 'component',
      tag: 'h2',
      selectors: [{ type: 'css', value: '.card h2' }],
      signature: signatureOf({ tag: 'h2' }),
    });
    if (!card.ok || !title.ok) throw new Error('add');
    setParent(doc, title.component.id, card.component.id);

    alignCatalogPropertyChildren(doc, catalog.catalog, card.component.id);
    expect(doc.components[title.component.id].kind).toBe('property');
    expect(doc.components[card.component.id].kind).toBe('component');
  });

  it('applyCatalogNesting walks every catalog component on the page', () => {
    const doc = emptyDoc('https://example.com/');
    const card = addComponent(doc, {
      name: 'Product Card',
      kind: 'component',
      tag: 'div',
      selectors: [{ type: 'css', value: '.card' }],
      signature: signatureOf(),
    });
    const price = addComponent(doc, {
      name: 'price',
      kind: 'component',
      tag: 'span',
      selectors: [{ type: 'css', value: '.price' }],
      signature: signatureOf({ tag: 'span' }),
    });
    if (!card.ok || !price.ok) throw new Error('add');
    setParent(doc, price.component.id, card.component.id);

    applyCatalogNesting(doc, catalog.catalog);
    expect(doc.components[price.component.id].kind).toBe('property');
  });
});