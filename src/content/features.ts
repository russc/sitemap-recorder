/** Turns a DOM element into the plain data the signature code works with. */
import { RawFeatures, Signature, buildSignature } from '../shared/signature';
import { SKIP_TAGS, boxOf, deepText } from './dom';

/** Attributes whose *presence* describes a variant of a component (their values are ignored). */
const VARIANT_ATTRS = [
  'slot',
  'color',
  'fill',
  'type',
  'size',
  'shape',
  'expand',
  'mode',
  'variant',
  'appearance',
  'orientation',
  'role',
];

function renderedChildren(el: Element): Element[] {
  const source = !el.children.length && el.shadowRoot ? el.shadowRoot.children : el.children;
  return [...source].filter((c) => !SKIP_TAGS.has(c.tagName));
}

/** Tags of the children and grandchildren, e.g. `div[img,h3,p]|button[]`. */
export function childShape(el: Element): string {
  return renderedChildren(el)
    .slice(0, 8)
    .map((child) => {
      const inner = renderedChildren(child)
        .slice(0, 6)
        .map((c) => c.localName)
        .join(',');
      return `${child.localName}[${inner}]`;
    })
    .join('|');
}

/** Angular puts a `_nghost-<id>` attribute on every component host; the id is stable per component. */
function angularHost(el: Element): string | undefined {
  for (const name of el.getAttributeNames()) {
    if (name.startsWith('_nghost-')) return name.slice('_nghost-'.length);
  }
  return undefined;
}

export function featuresOf(el: Element): RawFeatures {
  const box = boxOf(el);
  return {
    tag: el.localName,
    role: el.getAttribute('role') ?? undefined,
    host: angularHost(el),
    classes: [...el.classList],
    attrs: VARIANT_ATTRS.filter((name) => el.hasAttribute(name)),
    kids: childShape(el),
    width: box.width,
    height: box.height,
    viewportWidth: window.innerWidth,
  };
}

export const signatureOfElement = (el: Element): Signature => buildSignature(featuresOf(el));

/** Short visible text, to recognise a component in lists. */
export const textOfElement = (el: Element): string => deepText(el, 60);
