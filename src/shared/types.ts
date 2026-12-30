/**
 * Data model: the annotations of one page.
 *
 * A page holds the elements you marked: content areas (regions that hold other
 * things), components (reusable pieces) and properties (the details of a component).
 */
import type { Signature } from './signature';

export const SHADOW_SEP = ' >>> ';

// ---------------------------------------------------------------- basics

export type SelectorType = 'testid' | 'id' | 'href' | 'css' | 'text';

export interface Selector {
  type: SelectorType;
  /** css-like types may contain SHADOW_SEP between shadow boundaries; `text` is Playwright-style `tag:has-text("...")` */
  value: string;
}

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

// ---------------------------------------------------------------- annotations

/** What an element was marked as. */
export type ElementKind = 'area' | 'component' | 'property';

export const ELEMENT_KINDS: ElementKind[] = ['area', 'component', 'property'];

/** An element you named on the page: a content area, a component or a property. */
export interface ComponentInstance {
  id: string;
  /** what it was marked as */
  kind: ElementKind;
  /** enclosing content area or component, if any (a property never holds anything) */
  parentId?: string;
  /** free-text name chosen by you */
  name: string;
  /** free-text variant, for example "Horizontal" */
  variant?: string;
  tag: string;
  /** selectors to find the element again; the `css` one is the identity */
  selectors: Selector[];
  signature: Signature;
  rect?: Rect;
  /** short text found inside, for recognising it in lists */
  text?: string;
  /** the selectors no longer resolve on the live page */
  stale?: boolean;
  createdAt: number;
  updatedAt: number;
}

/** Everything marked on one page. */
export interface PageDoc {
  /** see `pageKeyOf`: the address of the page without tracking parameters */
  key: string;
  url: string;
  title: string;
  createdAt: number;
  updatedAt: number;
  components: Record<string, ComponentInstance>;
}

/** What the learning feature remembers about a labelled element. */
export interface LearnedExample {
  id: string;
  signature: Signature;
  name: string;
  /** what it was marked as, offered again when it is suggested */
  kind?: ElementKind;
  /** the variant that went with this name, offered again when it is suggested */
  variant?: string;
  /** times you confirmed (or accepted a suggestion for) this signature with this name */
  accepted: number;
  /** times you rejected this name as a suggestion for this signature */
  rejected: number;
  lastSeen: number;
}

// ---------------------------------------------------------------- shared helpers

/**
 * What a mark is called on screen: content areas are prefixed ("Content Area - Main") and a
 * variant is appended ("Card - Alert").
 */
export const componentTitle = (c: { name: string; kind: ElementKind; variant?: string }) => {
  const named = c.kind === 'area' ? `Content Area - ${c.name}` : c.name;
  return c.variant ? `${named} - ${c.variant}` : named;
};

/** Normalizes a free-text name so "Product Card" and "product  card" count as one name. */
export const nameKey = (name: string) => name.replace(/\s+/g, ' ').trim().toLowerCase();
