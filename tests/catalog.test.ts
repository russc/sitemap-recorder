import { describe, expect, it } from 'vitest';
import {
  blockForComponentName,
  catalogSummary,
  componentLabels,
  parseComponentCatalog,
  propertyHintsFor,
} from '../src/shared/catalog';

describe('parseComponentCatalog', () => {
  it('accepts minimal blocks with string prop lists', () => {
    const result = parseComponentCatalog({
      blocks: [{ label: 'Hero', props: ['heading', 'image'] }],
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.catalog.blocks).toEqual([{ label: 'Hero', props: ['heading', 'image'] }]);
  });

  it('reads top-level keys when props is an object', () => {
    const result = parseComponentCatalog({
      blocks: [
        {
          label: 'Card Grid',
          props: { heading: { type: 'text' }, cards: { type: 'array' } },
          cms: true,
        },
      ],
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.catalog.blocks[0].props.sort()).toEqual(['cards', 'heading']);
  });

  it('rejects duplicate labels and invalid shapes', () => {
    expect(parseComponentCatalog(null).ok).toBe(false);
    expect(parseComponentCatalog({ blocks: [{}] }).ok).toBe(false);
    expect(
      parseComponentCatalog({
        blocks: [{ label: 'A', props: [] }, { label: 'a', props: [] }],
      }).ok,
    ).toBe(false);
  });
});

describe('catalog helpers', () => {
  const catalog = parseComponentCatalog({
    blocks: [
      { label: 'Hero Banner', props: ['heading', 'image'] },
      { label: 'Card', props: ['title'] },
    ],
  });
  if (!catalog.ok) throw new Error('fixture');

  it('looks up blocks and property hints case-insensitively', () => {
    expect(blockForComponentName(catalog.catalog, 'hero banner')?.label).toBe('Hero Banner');
    expect(propertyHintsFor(catalog.catalog, 'Card')).toEqual(['title']);
    expect(componentLabels(catalog.catalog)).toEqual(['Hero Banner', 'Card']);
  });

  it('summarizes for the settings panel', () => {
    expect(catalogSummary(catalog.catalog)).toEqual({
      count: 2,
      preview: 'Hero Banner, Card',
    });
  });
});