export const SCHEMA_VERSION = 1;
export const SHADOW_SEP = ' >>> ';

export type SelectorType = 'testid' | 'id' | 'href' | 'css' | 'text';
export interface Selector {
  type: SelectorType;
  /** css-like types may contain SHADOW_SEP between shadow boundaries; `text` is Playwright-style `tag:has-text("...")` */
  value: string;
}

export type NodeKind = 'page' | 'overlay';
export type ElementStatus = 'unseen' | 'covered' | 'noop' | 'external' | 'ignored' | 'blocked';
export type EdgeOutcome = 'navigates' | 'opensOverlay' | 'closesOverlay';
export type InterruptType = 'consent' | 'login' | 'other';

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface MapNode {
  id: string;
  kind: NodeKind;
  /** normalized route (pages) */
  route: string;
  /** a sample full URL for the page this state lives on */
  url: string;
  title: string;
  name?: string;
  notes?: string;
  parentId?: string;
  overlaySig?: string;
  overlayTag?: string;
  shot?: string;
  /** page itself is a login / auth page */
  auth?: boolean;
  /** only reachable while logged in */
  requiresAuth?: boolean;
  firstSeen: number;
  lastSeen: number;
  visits: number;
}

export interface MapElement {
  id: string;
  nodeId: string;
  fp: string;
  tag: string;
  ionType?: string;
  role?: string;
  label: string;
  /** resolved absolute href (or routerLink target) when known */
  href?: string;
  selectors: Selector[];
  rect?: Rect;
  firstSeen: number;
  lastSeen: number;
  clicks: number;
  noopClicks: number;
  externalClicks: number;
  ignored?: boolean;
  blocked?: boolean;
  manualCovered?: boolean;
  clickShot?: string;
}

export interface MapEdge {
  id: string;
  from: string;
  elementId: string;
  to: string;
  outcome: EdgeOutcome;
  hits: number;
  firstSeen: number;
  lastSeen: number;
}

export interface Interrupt {
  id: string;
  type: InterruptType;
  label: string;
  source: 'auto' | 'user';
  /** selectors for the banner/dialog root */
  root: Selector[];
  /** selectors for the action that dismisses it */
  dismiss: Selector[];
  dismissLabel?: string;
  firstSeen: number;
  lastSeen: number;
}

export interface Rules {
  /** e.g. "/item/:id" or "/users/*\/posts"; matching paths collapse onto the template */
  templates: string[];
  ignoreQuery: boolean;
  ignoredParams: string[];
  /** collapse numeric / uuid / long-hex path segments into :id */
  autoTemplate: boolean;
}

export interface SiteMap {
  schemaVersion: number;
  origin: string;
  createdAt: number;
  updatedAt: number;
  rootId?: string;
  nodes: Record<string, MapNode>;
  elements: Record<string, MapElement>;
  edges: Record<string, MapEdge>;
  interrupts: Record<string, Interrupt>;
  rules: Rules;
  /** user-merged routes: normalized route -> route it is folded into */
  aliases?: Record<string, string>;
}

/** What the content script reports for an interactive element. */
export interface ElementInput {
  fp: string;
  tag: string;
  ionType?: string;
  role?: string;
  label: string;
  href?: string;
  selectors: Selector[];
  rect?: Rect;
}

export interface OverlayInfo {
  sig: string;
  tag: string;
  title: string;
}

export interface InterruptHit {
  id: string;
  type: InterruptType;
  label: string;
  source: 'auto' | 'user';
  root: Selector[];
}

export interface SnapshotInput {
  url: string;
  title: string;
  overlay?: OverlayInfo | null;
  elements: ElementInput[];
  hasPassword?: boolean;
  interrupts?: InterruptHit[];
  loggedIn?: boolean;
  ts: number;
}

export interface Ctx {
  pageId: string;
  overlayId?: string;
}

export interface PendingClick {
  elementId: string;
  fromCtxId: string;
  ts: number;
  navigating?: boolean;
  deadline: number;
}

export type ChangeKind =
  | 'newPage'
  | 'newOverlay'
  | 'newEdge'
  | 'knownEdge'
  | 'noop'
  | 'external'
  | 'newElements'
  | 'interrupt'
  | 'revisit';

export interface Change {
  kind: ChangeKind;
  text: string;
  nodeId?: string;
  ts: number;
}

export interface CoverageEntry {
  status: ElementStatus;
  clicks: number;
  /** labels of targets this element leads to */
  targets: string[];
  inherited?: boolean;
}

export interface Coverage {
  ctxId: string;
  nodeLabel: string;
  total: number;
  covered: number;
  unseen: number;
  /** keyed by element fingerprint */
  entries: Record<string, CoverageEntry>;
}

export const DEFAULT_RULES: Rules = {
  templates: [],
  ignoreQuery: false,
  ignoredParams: [],
  autoTemplate: false,
};
