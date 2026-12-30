/**
 * Parts of a component: the elements inside it that get a label (image, icon, text...),
 * addressed relative to the component.
 *
 * A part's address is a list of child indexes, so it works on every look-alike
 * of the component, not just the one that was labelled.
 */
import type { PropertyType } from '../shared/types';

/** The children used for addresses: shadow-root children first, then light-DOM children. */
export function partChildren(el: Element): Element[] {
  return [...(el.shadowRoot?.children ?? []), ...el.children];
}

/** Address of `el` inside `root`, or null when `el` is not inside it. */
export function relativePath(root: Element, el: Element): number[] | null {
  const path: number[] = [];
  let current: Element = el;
  while (current !== root) {
    const parentNode: ParentNode | null = current.parentNode;
    if (!parentNode) return null;

    let parent: Element;
    let index: number;
    if (parentNode instanceof ShadowRoot) {
      parent = parentNode.host;
      index = [...parentNode.children].indexOf(current);
    } else if (parentNode instanceof Element) {
      parent = parentNode;
      index = (parent.shadowRoot?.children.length ?? 0) + [...parentNode.children].indexOf(current);
    } else {
      return null;
    }
    path.unshift(index);
    current = parent;
  }
  return path;
}

/** The element at `path` inside `root`, or null when the markup differs. */
export function resolveRelative(root: Element, path: number[]): Element | null {
  let current: Element = root;
  for (const index of path) {
    const next = partChildren(current)[index];
    if (!next) return null;
    current = next;
  }
  return current;
}

// ---------------------------------------------------------------- what a part is

const IMAGE_TAGS = new Set([
  'img',
  'picture',
  'video',
  'canvas',
  'ion-img',
  'ion-thumbnail',
  'ion-avatar',
]);
const INPUT_TAGS = new Set([
  'input',
  'select',
  'textarea',
  'ion-input',
  'ion-select',
  'ion-textarea',
]);
const BUTTON_TAGS = new Set(['button', 'ion-button', 'ion-fab-button']);
const TEXT_TAGS = new Set([
  'h1',
  'h2',
  'h3',
  'h4',
  'h5',
  'h6',
  'p',
  'span',
  'label',
  'li',
  'time',
  'strong',
  'em',
  'small',
  'ion-label',
  'ion-text',
]);

/** A sensible default type for the part, which the user can change before saving. */
export function propertyTypeFor(el: Element): PropertyType {
  const tag = el.localName;
  if (tag === 'svg' || /(^|-)icon($|-)/.test(tag)) return 'icon';
  if (IMAGE_TAGS.has(tag)) return 'image';
  if (BUTTON_TAGS.has(tag)) return 'button';
  if (tag === 'a' || tag === 'ion-router-link') return 'link';
  if (INPUT_TAGS.has(tag)) return 'input';
  if (TEXT_TAGS.has(tag) || hasOwnText(el)) return 'text';
  return 'other';
}

function hasOwnText(el: Element): boolean {
  return [...el.childNodes].some((n) => n.nodeType === Node.TEXT_NODE && !!n.textContent?.trim());
}
