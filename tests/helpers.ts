import { RawFeatures, Signature, buildSignature } from '../src/shared/signature';
import { Selector } from '../src/shared/types';

export const ORIGIN = 'https://example.com';
export const url = (path: string) => ORIGIN + path;

export function signatureOf(overrides: Partial<RawFeatures> = {}): Signature {
  return buildSignature({
    tag: 'app-card',
    host: 'abc123',
    classes: ['card', 'elevated'],
    attrs: ['color'],
    kids: 'div[img,h3,p]|button[]',
    width: 300,
    height: 200,
    viewportWidth: 1200,
    ...overrides,
  });
}

export const selectorsFor = (css: string): Selector[] => [{ type: 'css', value: css }];
