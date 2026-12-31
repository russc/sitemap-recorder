import { describe, expect, it } from 'vitest';
import { parseComponentCatalog } from '../src/shared/catalog';
import { suggestMark } from '../src/shared/catalog-suggest';
import { recordAccepted, suggest } from '../src/shared/learning';
import { signatureOf } from './helpers';

describe('suggestMark', () => {
  const catalog = parseComponentCatalog({
    blocks: [{ label: 'Product Card', props: ['heading', 'image', 'price'] }],
  });
  if (!catalog.ok) throw new Error('fixture');

  const headingSig = signatureOf({ tag: 'h2', classes: ['title'] });
  const learnedSig = signatureOf({ classes: ['product'] });

  it('prefers learned names over the catalog when not inside that parent', () => {
    const learned = recordAccepted([], learnedSig, 'Sale Card', 1);
    expect(suggest(learned, learnedSig)?.name).toBe('Sale Card');
    const both = suggestMark(learned, catalog.catalog, learnedSig, {});
    expect(both?.name).toBe('Sale Card');
  });

  it('coerces learned component names to catalog properties inside a catalog parent', () => {
    const learned = recordAccepted([], headingSig, 'Sale Card', 1, undefined, 'component');
    const inside = suggestMark(learned, catalog.catalog, headingSig, {
      parentComponentName: 'Product Card',
    });
    expect(inside).toMatchObject({ name: 'heading', kind: 'property' });
  });

  it('suggests a catalog property when inside a matching component', () => {
    const guess = suggestMark([], catalog.catalog, headingSig, {
      parentComponentName: 'Product Card',
    });
    expect(guess).toMatchObject({ name: 'heading', kind: 'property' });
    expect(guess?.alternatives).toContain('image');
  });

  it('returns null without a parent component or catalog hit', () => {
    expect(suggestMark([], catalog.catalog, headingSig, {})).toBeNull();
    expect(
      suggestMark([], catalog.catalog, headingSig, { parentComponentName: 'Unknown' }),
    ).toBeNull();
  });
});