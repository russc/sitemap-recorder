/**
 * Data model: the annotations of one page.
 *
 * A page holds elements you marked: content areas (regions that hold other
 * components), components (reusable pieces) and the parts inside a component.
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

export type PropertyType = 'image' | 'icon' | 'text' | 'button' | 'link' | 'input' | 'other';

export const PROPERTY_TYPES: PropertyType[] = [
  'image',
  'icon',
  'text',
  'button',
  'link',
  'input',
  'other',
];

/** An element inside a component that you labelled, for example the "image" of a card. */
export interface ComponentProperty {
  id: string;
  /** free-text name, unique within the component */
  name: string;
  type: PropertyType;
  /**
   * Where the element is, relative to the component's own element: child indexes
   * through the composed tree (shadow roots included). Because it is not tied to
   * one page's markup, it can be applied to look-alike components.
   */
  path: number[];
  tag: string;
  /** short text found inside, for recognising it */
  text?: string;
}

/** A content area or a component: an element you named on the page. */
export interface ComponentInstance {
  id: string;
  /** enclosing content area or component, if any */
  parentId?: string;
  /** free-text name chosen by you */
  name: string;
  /** free-text variant, for example "Horizontal" */
  variant?: string;
  /** a region of the page that holds other components, shown as "Content Area - Name"; it has no parts */
  contentArea?: boolean;
  /** labelled parts of the component */
  properties?: ComponentProperty[];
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
  /** the variant that went with this name, offered again when it is suggested */
  variant?: string;
  /** times you confirmed (or accepted a suggestion for) this signature with this name */
  accepted: number;
  /** times you rejected this name as a suggestion for this signature */
  rejected: number;
  lastSeen: number;
}

// ---------------------------------------------------------------- shared helpers

/** What a component is called on screen: content areas are prefixed. */
export const componentTitle = (c: { name: string; contentArea?: boolean }) =>
  c.contentArea ? `Content Area - ${c.name}` : c.name;

/** Normalizes a free-text name so "Product Card" and "product  card" count as one name. */
export const nameKey = (name: string) => name.replace(/\s+/g, ' ').trim().toLowerCase();
