/**
 * Everything that travels between the three parts of the extension:
 * content script <-> service worker <-> side panel.
 */
import type { ComponentCatalog } from './catalog';
import type { CanvasListEntry, CanvasSummary } from './canvas';
import type { Confidence } from './signature';
import type { Signature } from './signature';
import type {
  ComponentInstance,
  ElementKind,
  LearnedExample,
  PageDoc,
  Rect,
  Selector,
} from './types';

// ---------------------------------------------------------------- settings

export interface Settings {
  forceOpenShadow: boolean;
  /** lowest confidence at which suggestions are shown */
  minConfidence: Confidence;
}

export const DEFAULT_SETTINGS: Settings = {
  forceOpenShadow: false,
  minConfidence: 'medium',
};

// ---------------------------------------------------------------- shared shapes

/** A component as the content script needs to know it (enough to find and outline it). */
export interface ComponentView {
  id: string;
  name: string;
  variant?: string;
  kind: ElementKind;
  parentId?: string;
  selectors: Selector[];
  signature: Signature;
  stale?: boolean;
}

/** Everything the content script needs to know about the current tab. */
export interface ContentSync {
  selecting: boolean;
  settings: Pick<Settings, 'minConfidence'>;
  /** the page being annotated */
  page: { key: string; title: string };
  components: ComponentView[];
  /** examples to compute suggestions from */
  learned: LearnedExample[];
  /** component / property name vocabulary for this origin */
  catalog: ComponentCatalog | null;
}

/** A guess shown in the panel; the content script owns the element. */
export interface SuggestionItem {
  id: string;
  name: string;
  variant?: string;
  kind: ElementKind;
  confidence: Confidence;
  score: number;
  tag: string;
  text?: string;
}

/** What the content script sends to mark an element. */
export interface ComponentDraft {
  name: string;
  variant?: string;
  kind: ElementKind;
  tag: string;
  selectors: Selector[];
  signature: Signature;
  rect?: Rect;
  text?: string;
  /** innermost existing component that contains this one */
  parentId?: string;
  /** existing components that sit inside this one and should become its children */
  adoptIds?: string[];
}

export type DraftSource = 'manual' | 'suggestion';

export interface MeasureReply {
  /** the element's box in viewport CSS pixels after it was scrolled into view */
  rect: Rect;
  viewport: { w: number; h: number };
}

// ---------------------------------------------------------------- content -> background

export type ContentMsg =
  | { type: 'hello'; url: string; title: string }
  | { type: 'pageChanged'; url: string; title: string }
  | { type: 'component:add'; drafts: ComponentDraft[]; source: DraftSource }
  | { type: 'component:reject'; signature: Signature; name: string }
  | { type: 'component:update'; id: string; name: string; variant?: string; kind?: ElementKind }
  | { type: 'component:delete'; id: string }
  | { type: 'component:stale'; stale: string[]; fresh: string[] }
  | { type: 'suggestions'; items: SuggestionItem[] }
  | { type: 'mark:activate'; id: string };

export interface ContentReply {
  sync?: ContentSync;
  error?: string;
  /** ids of the components that were created or updated, in draft order */
  ids?: string[];
}

// ---------------------------------------------------------------- background -> content

export type ToContentMsg =
  | { type: 'sync'; sync: ContentSync }
  | { type: 'rescan' }
  | { type: 'suggestion'; action: 'accept' | 'reject'; ids: string[] }
  | { type: 'highlight'; id: string | null; scroll?: boolean }
  | { type: 'exportPrepare' }
  | { type: 'exportScroll'; y: number }
  | { type: 'exportRestore' };

/** One annotation as it sits on the page right now, in page (document) pixels. */
export interface ExportItem {
  id: string;
  kind: ElementKind;
  name: string;
  variant?: string;
  rect: Rect;
}

/** What the content script reports before the page is captured. */
export interface ExportPrep {
  width: number;
  height: number;
  /** viewport size in CSS pixels */
  viewport: { w: number; h: number };
  /** when scroll is inside a sub-rectangle (e.g. ion-content), crop each tile to this */
  clip?: { x: number; y: number; w: number; h: number };
  scrollX: number;
  scrollY: number;
  items: ExportItem[];
}

// ---------------------------------------------------------------- side panel -> background

export interface PanelState {
  tab: { id: number; url: string; title: string; origin: string | null } | null;
  settings: Settings;
  selecting: boolean;
  /** what is marked on the tab's page (null when there is no page to annotate) */
  doc: PageDoc | null;
  suggestions: SuggestionItem[];
  /** a page is being captured or the canvas is being exported */
  exporting: boolean;
  /** the active canvas (no marks, no pictures) */
  activeCanvasId: string;
  canvases: CanvasListEntry[];
  canvas: CanvasSummary;
  /** imported component catalog for the active tab's origin */
  catalogStatus: { count: number; preview: string } | null;
}

export type PanelMsg =
  | { type: 'panel:getState'; tabId?: number }
  | { type: 'panel:setSelecting'; tabId: number; on: boolean }
  | { type: 'panel:setSettings'; settings: Partial<Settings> }
  | { type: 'panel:renameComponent'; key: string; id: string; name: string }
  | { type: 'panel:deleteComponent'; key: string; id: string }
  | { type: 'panel:setVariant'; key: string; id: string; variant: string }
  | { type: 'panel:setKind'; key: string; id: string; kind: ElementKind }
  | { type: 'panel:setParent'; key: string; id: string; parentId: string | null }
  | { type: 'panel:createGrouping'; key: string }
  | { type: 'panel:resetLearned'; origin: string }
  | { type: 'panel:setCatalog'; origin: string; catalog: ComponentCatalog | null }
  | { type: 'panel:suggestion'; tabId: number; action: 'accept' | 'reject'; ids: string[] }
  | { type: 'panel:highlight'; tabId: number; id: string | null; scroll?: boolean }
  | { type: 'panel:clear'; key: string }
  | { type: 'panel:rescan'; tabId: number }
  /** capture the page with its marks and append a snapshot to a card */
  | {
      type: 'panel:canvasAdd';
      tabId?: number;
      cardId?: string;
      newCard?: { title: string };
    }
  | {
      type: 'panel:canvasCard';
      id: string;
      change: { title: string } | { removeShot: string } | { remove: true };
    }
  /** a card was dragged on the canvas */
  | { type: 'panel:canvasMove'; id: string; x: number; y: number }
  | { type: 'panel:canvasTitle'; title: string }
  | { type: 'panel:canvasClear' }
  | { type: 'panel:canvasSelect'; id: string }
  | { type: 'panel:canvasNew'; title?: string }
  | { type: 'panel:canvasDelete'; id: string }
  /** save the canvas as a page, a JSON file and the pictures */
  | { type: 'panel:canvasExport'; returnData?: boolean }
  /** open the canvas in a tab */
  | { type: 'panel:canvasOpen'; canvasId?: string; cardId?: string };

export interface CanvasExportResult {
  /** folder in Downloads that holds the files */
  folder: string;
  files: string[];
  cards: number;
  /** only when asked for (tests): the files' contents */
  data?: { html: string; json: string; images: Record<string, string> };
}

export interface PanelReply {
  ok?: boolean;
  error?: string;
  state?: PanelState;
  /** the request needs a yes from the user first: ask, then repeat it with the flag set */
  confirm?: string;
  /** the card a page was filed on */
  cardId?: string;
  shotId?: string;
  export?: CanvasExportResult;
}

export const MAP_CHANGED = 'event:mapChanged';
export const MARK_ACTIVATED = 'event:markActivated' as const;

export type { ComponentInstance };
