import { describe, expect, it } from 'vitest';
import { cardHash, cardIdFromHash, cardUrl } from '../src/viewer/link';

describe('card links', () => {
  it('reads the card a hash points at', () => {
    expect(cardIdFromHash('#card=c1abc')).toBe('c1abc');
    expect(cardIdFromHash('card=c1abc')).toBe('c1abc');
    expect(cardIdFromHash('#card=')).toBeNull();
    expect(cardIdFromHash('#other')).toBeNull();
    expect(cardIdFromHash('')).toBeNull();
  });

  it('builds a link to a card on the same canvas', () => {
    expect(cardHash('c1')).toBe('#card=c1');
    expect(cardUrl('file:///tmp/export/index.html', 'main', 'c1')).toBe(
      'file:///tmp/export/index.html?c=main#card=c1',
    );
    expect(cardUrl('chrome-extension://abc/canvas.html#card=old', 'cv1', 'c2')).toBe(
      'chrome-extension://abc/canvas.html?c=cv1#card=c2',
    );
  });
});
