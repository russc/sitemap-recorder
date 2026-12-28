import { describe, expect, it } from 'vitest';
import { normalizeUrl } from '../src/shared/normalize';
import { DEFAULT_RULES, Rules } from '../src/shared/types';

const rules = (r: Partial<Rules> = {}): Rules => ({
  ...DEFAULT_RULES,
  templates: [],
  ignoredParams: [],
  ...r,
});

describe('normalizeUrl', () => {
  it('strips tracking params, sorts query, drops trailing slash and plain anchors', () => {
    expect(normalizeUrl('https://a.com/x/?b=2&utm_source=z&a=1#section', rules())).toBe(
      '/x?a=1&b=2',
    );
  });

  it('keeps hash routes', () => {
    expect(normalizeUrl('https://a.com/#/home', rules())).toBe('/#/home');
    expect(normalizeUrl('https://a.com/#!/home?x=1&utm_medium=q', rules())).toBe('/#/home?x=1');
  });

  it('applies templates and auto templates', () => {
    expect(normalizeUrl('https://a.com/item/12', rules({ templates: ['/item/:id'] }))).toBe(
      '/item/:id',
    );
    expect(
      normalizeUrl('https://a.com/users/7/posts', rules({ templates: ['/users/*/posts'] })),
    ).toBe('/users/7/posts');
    expect(
      normalizeUrl(
        'https://a.com/o/123/p/550e8400-e29b-41d4-a716-446655440000',
        rules({ autoTemplate: true }),
      ),
    ).toBe('/o/:id/p/:id');
    expect(normalizeUrl('https://a.com/#/item/9', rules({ templates: ['/item/:id'] }))).toBe(
      '/#/item/:id',
    );
  });

  it('can ignore the query string or specific params', () => {
    expect(normalizeUrl('https://a.com/s?q=1&page=2', rules({ ignoreQuery: true }))).toBe('/s');
    expect(normalizeUrl('https://a.com/s?q=1&page=2', rules({ ignoredParams: ['page'] }))).toBe(
      '/s?q=1',
    );
  });
});
