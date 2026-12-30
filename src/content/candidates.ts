/**
 * Finds the elements on a page that could reasonably be reusable components.
 * This is a heuristic: anything it misses can still be picked with "inspect any element".
 */
import { Signature } from '../shared/signature';
import {
  HEATMAP_HOST_ID,
  SKIP_TAGS,
  boxOf,
  isTooBigForTarget,
  isVisible,
  matchesInteractive,
} from './dom';
import { childShape, signatureOfElement } from './features';

/** Which kinds of elements count as candidates (they are only used to find look-alikes). */
export interface CandidateFilters {
  /** custom elements, Angular component hosts, ion-* components */
  components: boolean;
  /** header, nav, footer, aside, form, table, dialog, ARIA landmarks and widgets */
  landmarks: boolean;
  /** siblings that share one structure (cards, list rows) */
  repeated: boolean;
  /** buttons, inputs and anything with a click listener */
  controls: boolean;
}

export type CandidateKind = keyof CandidateFilters;

export interface Candidate {
  el: Element;
  kinds: Set<CandidateKind>;
  signature: Signature;
}

const MAX_SCANNED = 25000;
const MAX_CANDIDATES = 900;
const MIN_WIDTH = 24;
const MIN_HEIGHT = 16;

/** ion-* elements that only lay out a page and are never a component on their own. */
const LAYOUT_ION = new Set([
  'ion-app',
  'ion-router-outlet',
  'ion-content',
  'ion-grid',
  'ion-row',
  'ion-col',
  'ion-page',
  'ion-tabs',
  'ion-split-pane',
  'ion-nav',
  'ion-backdrop',
]);

const LANDMARK_TAGS = new Set([
  'header',
  'nav',
  'footer',
  'aside',
  'form',
  'table',
  'dialog',
  'article',
  'figure',
  'fieldset',
  'details',
]);

const LANDMARK_ROLES = new Set([
  'banner',
  'navigation',
  'contentinfo',
  'complementary',
  'search',
  'form',
  'dialog',
  'alertdialog',
  'alert',
  'tablist',
  'tab',
  'tabpanel',
  'menu',
  'menubar',
  'listbox',
  'tree',
  'grid',
  'table',
  'toolbar',
  'tooltip',
  'progressbar',
  'region',
  'figure',
]);

const CONTROL_ROLES = new Set([
  'button',
  'checkbox',
  'radio',
  'switch',
  'menuitem',
  'option',
  'slider',
  'combobox',
  'textbox',
  'searchbox',
  'spinbutton',
]);

// ---------------------------------------------------------------- classification

function isAngularHost(el: Element): boolean {
  return el.getAttributeNames().some((name) => name.startsWith('_nghost-'));
}

function isComponent(el: Element): boolean {
  if (isAngularHost(el)) return true;
  if (!el.localName.includes('-')) return false;
  return !LAYOUT_ION.has(el.localName);
}

function isLandmark(el: Element): boolean {
  if (LANDMARK_TAGS.has(el.localName)) return true;
  const role = el.getAttribute('role');
  if (role && LANDMARK_ROLES.has(role)) return true;
  // a real list (not a one-item wrapper) is a structure worth naming
  if ((el.localName === 'ul' || el.localName === 'ol') && el.children.length >= 3) return true;
  return false;
}

function isControl(el: Element): boolean {
  const tag = el.localName;
  if (tag === 'button' || tag === 'select' || tag === 'textarea') return true;
  if (tag === 'input') return (el as HTMLInputElement).type !== 'hidden';
  const role = el.getAttribute('role');
  if (role && CONTROL_ROLES.has(role)) return true;
  // links count only when they wrap more than text (card links, image links)
  if (tag === 'a') return el.children.length > 0 && el.hasAttribute('href');
  return tag !== 'a' && matchesInteractive(el);
}

/** Group key for "siblings with the same structure". */
function structureKey(el: Element): string {
  const classes = [...el.classList]
    .filter((c) => !/\d|^ng-|^ion-/.test(c))
    .sort()
    .join('.');
  return `${el.localName}|${classes}|${childShape(el)}`;
}

const REPEATABLE_TEXT_TAGS = new Set(['li', 'tr', 'article']);

function worthRepeating(el: Element): boolean {
  return (
    el.children.length > 0 || REPEATABLE_TEXT_TAGS.has(el.localName) || el.localName.includes('-')
  );
}

// ---------------------------------------------------------------- scanning

function rightSize(el: Element): boolean {
  const box = boxOf(el);
  return box.width >= MIN_WIDTH && box.height >= MIN_HEIGHT && !isTooBigForTarget(el);
}

/**
 * Walks the whole page (including shadow roots) and returns candidates that
 * pass `filters`. Elements that are not visible or are page-sized are skipped.
 */
export function findCandidates(filters: CandidateFilters): Candidate[] {
  const kindsOf = new Map<Element, Set<CandidateKind>>();
  const mark = (el: Element, kind: CandidateKind) => {
    const kinds = kindsOf.get(el) ?? new Set<CandidateKind>();
    kinds.add(kind);
    kindsOf.set(el, kinds);
  };
  let scanned = 0;

  const walk = (parent: ParentNode) => {
    const children = [...parent.children].filter(
      (el) => !SKIP_TAGS.has(el.tagName) && el.localName !== 'svg' && el.id !== HEATMAP_HOST_ID,
    );

    // siblings that share one structure are probably instances of the same component
    const groups = new Map<string, Element[]>();
    for (const el of children) {
      if (!worthRepeating(el)) continue;
      const key = structureKey(el);
      groups.set(key, [...(groups.get(key) ?? []), el]);
    }
    for (const group of groups.values()) {
      if (group.length >= 2) group.forEach((el) => mark(el, 'repeated'));
    }

    for (const el of children) {
      if (scanned++ > MAX_SCANNED) return;
      if (getComputedStyle(el).display === 'none') continue;
      if (isComponent(el)) mark(el, 'components');
      if (isLandmark(el)) mark(el, 'landmarks');
      if (isControl(el)) mark(el, 'controls');
      walk(el);
      if (el.shadowRoot) walk(el.shadowRoot);
    }
  };
  walk(document);

  const out: Candidate[] = [];
  for (const [el, kinds] of kindsOf) {
    if (out.length >= MAX_CANDIDATES) break;
    const wanted = [...kinds].filter((k) => filters[k]);
    if (!wanted.length || !isVisible(el) || !rightSize(el)) continue;
    out.push({ el, kinds: new Set(wanted), signature: signatureOfElement(el) });
  }
  return out;
}
