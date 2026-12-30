import { describe, expect, it } from 'vitest';
import {
  deleteExample,
  mergeExamples,
  moveExample,
  recordAccepted,
  recordRejected,
  renameExamples,
  suggest,
} from '../src/shared/learning';
import { normalizeClasses, similarity, signatureKey } from '../src/shared/signature';
import type { LearnedExample } from '../src/shared/types';
import { signatureOf } from './helpers';

describe('signature', () => {
  it('ignores volatile classes, text and exact size', () => {
    const a = signatureOf({ classes: ['card', 'ng-star-inserted', 'hydrated', 'css-1a2b3c4d'] });
    const b = signatureOf({ classes: ['card', 'active', 'ng-tns-c12-4'], width: 310 });
    expect(signatureKey(a)).toBe(signatureKey(b));
    expect(normalizeClasses(['b', 'a', 'a', 'ion-focused', 'md'])).toEqual(['a', 'b']);
  });

  it('scores identical as 1, similar high, different tags 0', () => {
    const base = signatureOf();
    expect(similarity(base, signatureOf())).toBe(1);
    expect(similarity(base, signatureOf({ tag: 'div' }))).toBe(0);
    const variant = signatureOf({ classes: ['card'], width: 280 });
    expect(similarity(base, variant)).toBeGreaterThan(0.85);
    const different = signatureOf({
      host: 'zzz999',
      classes: ['banner'],
      kids: 'span[]',
      width: 1200,
      height: 40,
    });
    expect(similarity(base, different)).toBeLessThan(0.5);
  });

  it('a different angular host marker pulls the score down', () => {
    expect(similarity(signatureOf(), signatureOf({ host: 'other' }))).toBeLessThan(0.8);
  });
});

describe('learning', () => {
  const card = signatureOf();
  const cardVariant = signatureOf({ classes: ['card'], width: 280 });
  const banner = signatureOf({ tag: 'div', host: undefined, classes: ['banner'], kids: 'p[]' });

  it('suggests a name for look-alikes, never for different elements', () => {
    let learned: LearnedExample[] = [];
    learned = recordAccepted(learned, card, 'Product Card', 1);
    expect(suggest(learned, card)).toMatchObject({ name: 'Product Card', confidence: 'high' });
    expect(suggest(learned, cardVariant)?.name).toBe('Product Card');
    expect(suggest(learned, banner)).toBeNull();
  });

  it('never suggests a content area, even when it looks the same', () => {
    let learned = recordAccepted([], card, 'Main', 1, undefined, 'area');
    expect(suggest(learned, card)).toBeNull();
    // a component with the same look is still suggested
    learned = recordAccepted(learned, card, 'Card', 2, undefined, 'component');
    expect(suggest(learned, card)).toMatchObject({ name: 'Card', kind: 'component' });
  });

  it('suggests what it was marked as, and follows a change of kind', () => {
    let learned = recordAccepted([], card, 'Title', 1, undefined, 'property');
    expect(suggest(learned, card)).toMatchObject({ name: 'Title', kind: 'property' });
    learned = moveExample(learned, card, 'Title', 'Title', 2, undefined, 'component');
    expect(suggest(learned, card)).toMatchObject({ kind: 'component' });
    expect(learned).toHaveLength(1);
  });

  it('counts repeated acceptance on one example', () => {
    let learned = recordAccepted([], card, 'Card', 1);
    learned = recordAccepted(learned, card, 'card', 2);
    expect(learned).toHaveLength(1);
    expect(learned[0].accepted).toBe(2);
  });

  it('rejecting silences a name for look-alikes but keeps other names', () => {
    let learned = recordAccepted([], card, 'Product Card', 1);
    learned = recordRejected(learned, card, 'Product Card', 2);
    expect(suggest(learned, card)).toBeNull();

    learned = recordAccepted(learned, card, 'Teaser', 3);
    expect(suggest(learned, card)?.name).toBe('Teaser');
  });

  it('a name accepted more often than rejected still shows up', () => {
    let learned = recordAccepted([], card, 'Card', 1);
    learned = recordAccepted(learned, card, 'Card', 2);
    learned = recordRejected(learned, card, 'Card', 3);
    expect(suggest(learned, card)?.name).toBe('Card');
  });

  it('offers other names as alternatives, most similar first', () => {
    let learned = recordAccepted([], card, 'Product Card', 1);
    learned = recordAccepted(learned, cardVariant, 'Teaser', 2);
    const result = suggest(learned, card)!;
    expect(result.name).toBe('Product Card');
    expect(result.alternatives).toEqual(['Teaser']);
  });

  it('renaming folds examples into the new name', () => {
    let learned = recordAccepted([], card, 'Card', 1);
    learned = recordAccepted(learned, cardVariant, 'Tile', 2);
    learned = renameExamples(learned, 'Card', 'Tile');
    expect(learned.every((e) => e.name === 'Tile')).toBe(true);
    expect(suggest(learned, card)?.name).toBe('Tile');
  });

  it('merges and deletes examples', () => {
    const a = recordAccepted([], card, 'Card', 1);
    const b = recordAccepted([], card, 'Card', 2);
    const merged = mergeExamples(a, b);
    expect(merged).toHaveLength(1);
    expect(merged[0].accepted).toBe(2);
    expect(deleteExample(merged, merged[0].id)).toEqual([]);
  });
});
