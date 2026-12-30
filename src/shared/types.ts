/**
 * Data model of a site map (schema v2, curated).
 *
 * A map is a hand-built tree of pages. Each page holds the reusable components
 * that were picked on it, and each component has a free-form name that can later
 * be mapped to a design-system component.
 */
import type { Signature } from './signature';

export const SCHEMA_VERSION = 2;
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

// ---------------------------------------------------------------- pages

export type PageKind = 'page' | 'overlay';

export interface PageNode {
  /** `page|<route>` for pages, `overlay|<pageId>|<name key>` for overlays */
  id: string;
  kind: PageKind;
  /** your own label for the page; this is what trees, mindmaps and exports show */
  name: string;
  /** normalized route, the identity of a page */
  route: string;
  /** the address that was open when the page was added */
  url: string;
  /** document.title at that moment (reference only) */
  title: string;
  notes?: string;
  parentId?: string;
  /** position among the siblings of the same parent */
  order: number;
  requiresAuth?: boolean;
  /** id of the page screenshot in the shots store */
  shot?: string;
  createdAt: number;
  updatedAt: number;
}

// ---------------------------------------------------------------- components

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

export interface ComponentInstance {
  id: string;
  pageId: string;
  /** enclosing component on the same page, if any */
  parentId?: string;
  /** free-text name chosen by you */
  name: string;
  /** free-text variant of the component, for example "Horizontal" */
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
  /** element screenshot id */
  shot?: string;
  /** the element was taller or wider than the viewport, so the screenshot is cut off */
  clipped?: boolean;
  /** the selectors no longer resolve on the live page */
  stale?: boolean;
  /** design-system component for this instance only (overrides the mapping of its name) */
  designSystemId?: string | null;
  createdAt: number;
  updatedAt: number;
}

// ---------------------------------------------------------------- design system

export interface DesignSystemComponent {
  id: string;
  name: string;
  category?: string;
  description?: string;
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

// ---------------------------------------------------------------- rules and map

export interface Rules {
  /** e.g. "/item/:id" or "/users/*\/posts"; matching paths collapse onto the template */
  templates: string[];
  ignoreQuery: boolean;
  ignoredParams: string[];
  /** collapse numeric / uuid / long-hex path segments into :id */
  autoTemplate: boolean;
}

export const DEFAULT_RULES: Rules = {
  templates: [],
  ignoreQuery: false,
  ignoredParams: [],
  autoTemplate: false,
};

export interface SiteMap {
  schemaVersion: number;
  origin: string;
  createdAt: number;
  updatedAt: number;
  rootId?: string;
  pages: Record<string, PageNode>;
  components: Record<string, ComponentInstance>;
  /** normalized component name -> design-system component id (null = deliberately unmapped) */
  mappings: Record<string, string | null>;
  learned: LearnedExample[];
  rules: Rules;
}

// ---------------------------------------------------------------- shared helpers

/** Normalizes a free-text name so "Product Card" and "product  card" count as one name. */
/** What a component is called on screen: content areas are prefixed. */
export const componentTitle = (c: { name: string; contentArea?: boolean }) =>
  c.contentArea ? `Content Area - ${c.name}` : c.name;

export const nameKey = (name: string) => name.replace(/\s+/g, ' ').trim().toLowerCase();
