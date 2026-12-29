/**
 * Structural signature of an element: what it "looks like" independent of its
 * text, ids, position or the data it shows. Signatures are what lets the
 * recorder suggest "this is probably another Product Card" on other pages.
 *
 * Pure functions only. The content script turns a DOM element into
 * `RawFeatures` (content/features.ts) and everything else happens here.
 */

export interface RawFeatures {
  tag: string;
  role?: string;
  /** Angular component marker: the suffix of the `_nghost-*` attribute */
  host?: string;
  classes: string[];
  /** names (not values) of the attributes that describe a variant, e.g. color, slot, fill */
  attrs: string[];
  /** two-level tag shape of the children, see `childShape` in content/features.ts */
  kids: string;
  width: number;
  height: number;
  viewportWidth: number;
}

export interface Signature {
  tag: string;
  role?: string;
  host?: string;
  /** normalized, sorted class names */
  classes: string[];
  attrs: string[];
  kids: string;
  /** coarse size class such as "w25:wide" */
  size: string;
}

// ---------------------------------------------------------------- building

/** Classes that carry no component identity: framework state, hashes, generated names. */
const NOISE_CLASS = [
  /^ng-/,
  /^ion-(activatable|activated|focused|focusable|touched|untouched|pristine|dirty|valid|invalid|page)/,
  /^(hydrated|md|ios|sc-[\w-]+|jsx-\d+|css-[\w-]+)$/,
  /^(active|selected|hover|hovered|focus|focused|open|opened|show|shown|hide|hidden|disabled|loading|visible|checked|expanded|collapsed)$/,
  /^_/,
  /\d{3,}/,
  /[0-9a-f]{6,}/,
];

export function normalizeClasses(classes: string[]): string[] {
  const kept = classes.filter((c) => c && !NOISE_CLASS.some((re) => re.test(c)));
  return [...new Set(kept)].sort().slice(0, 8);
}

function widthBucket(width: number, viewportWidth: number): string {
  const share = viewportWidth > 0 ? width / viewportWidth : 0;
  if (share < 0.1) return 'w10';
  if (share < 0.25) return 'w25';
  if (share < 0.5) return 'w50';
  if (share < 0.9) return 'w90';
  return 'w100';
}

function aspectBucket(width: number, height: number): string {
  const ratio = height > 0 ? width / height : 1;
  if (ratio > 3) return 'wide';
  if (ratio > 1.2) return 'landscape';
  if (ratio > 0.8) return 'square';
  return 'tall';
}

export function buildSignature(raw: RawFeatures): Signature {
  const signature: Signature = {
    tag: raw.tag,
    classes: normalizeClasses(raw.classes),
    attrs: [...new Set(raw.attrs)].sort(),
    kids: raw.kids,
    size: `${widthBucket(raw.width, raw.viewportWidth)}:${aspectBucket(raw.width, raw.height)}`,
  };
  if (raw.role) signature.role = raw.role;
  if (raw.host) signature.host = raw.host;
  return signature;
}

/** Stable string form: two signatures are "exactly equal" when their keys match. */
export function signatureKey(s: Signature): string {
  return [s.tag, s.role ?? '', s.host ?? '', s.classes.join('.'), s.attrs.join(','), s.kids, s.size]
    .join('|')
    .toLowerCase();
}

// ---------------------------------------------------------------- comparing

function jaccard(a: string[], b: string[]): number {
  if (!a.length && !b.length) return 1;
  const setB = new Set(b);
  const shared = a.filter((x) => setB.has(x)).length;
  return shared / (a.length + b.length - shared);
}

/** Fraction of tags shared by two child shapes such as "div[span,img]|p[]". */
function kidsSimilarity(a: string, b: string): number {
  if (a === b) return 1;
  const tags = (shape: string) => shape.split(/[|\[\],]+/).filter(Boolean);
  return jaccard(tags(a), tags(b));
}

function sizeSimilarity(a: string, b: string): number {
  if (a === b) return 1;
  const [wa, aa] = a.split(':');
  const [wb, ab] = b.split(':');
  return (wa === wb ? 0.5 : 0) + (aa === ab ? 0.5 : 0);
}

/** Relative weight of each feature; the weights of missing optional features are dropped. */
const WEIGHTS = { host: 0.3, kids: 0.25, classes: 0.2, size: 0.1, attrs: 0.05, role: 0.1 };

/**
 * 0..1 similarity. Different tags never match. Equal keys give exactly 1.
 * The Angular host marker and the child shape count most.
 */
export function similarity(a: Signature, b: Signature): number {
  if (a.tag !== b.tag) return 0;
  if (signatureKey(a) === signatureKey(b)) return 1;

  let score = 0;
  let total = 0;
  const add = (weight: number, value: number) => {
    score += weight * value;
    total += weight;
  };

  if (a.host || b.host) add(WEIGHTS.host, a.host === b.host ? 1 : 0);
  if (a.role || b.role) add(WEIGHTS.role, a.role === b.role ? 1 : 0);
  add(WEIGHTS.kids, kidsSimilarity(a.kids, b.kids));
  add(WEIGHTS.classes, jaccard(a.classes, b.classes));
  add(WEIGHTS.attrs, jaccard(a.attrs, b.attrs));
  add(WEIGHTS.size, sizeSimilarity(a.size, b.size));

  // the tag matched, which is worth a little on its own
  const base = 0.1;
  return base + (1 - base) * (total ? score / total : 0);
}

export type Confidence = 'high' | 'medium';

export const HIGH_CONFIDENCE = 0.9;
export const MEDIUM_CONFIDENCE = 0.72;

export function confidenceOf(score: number): Confidence | null {
  if (score >= HIGH_CONFIDENCE) return 'high';
  if (score >= MEDIUM_CONFIDENCE) return 'medium';
  return null;
}
