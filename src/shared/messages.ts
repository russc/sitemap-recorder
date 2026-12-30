/**
 * Everything that travels between the three parts of the extension:
 * content script <-> service worker <-> side panel.
 */
import type { Confidence } from './signature';
import type { Signature } from './signature';
import type { PropertyInput } from './doc';
import type {
  ComponentInstance,
  ComponentProperty,
  LearnedExample,
  PageDoc,
  PropertyType,
  Rect,
  Selector,
} from './types';

// ---------------------------------------------------------------- settings

/** Which kinds of elements are outlined as candidates in select mode. */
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

export interface Settings {
  forceOpenShadow: boolean;
  /** allow selecting any element, not just candidates */
  inspectAny: boolean;
  /** lowest confidence at which suggestions are shown */
  minConfidence: Confidence;
  filters: CandidateFilters;
}

export const DEFAULT_SETTINGS: Settings = {
  forceOpenShadow: false,
  inspectAny: false,
  minConfidence: 'medium',
  filters: { components: true, landmarks: true, repeated: true, controls: true },
};

// ---------------------------------------------------------------- shared shapes

/** A component as the content script needs to know it (enough to find and outline it). */
export interface ComponentView {
  id: string;
  name: string;
  variant?: string;
  contentArea?: boolean;
  properties?: ComponentProperty[];
  parentId?: string;
  selectors: Selector[];
  signature: Signature;
  stale?: boolean;
}

/** Everything the content script needs to know about the current tab. */
export interface ContentSync {
  selecting: boolean;
  settings: Pick<Settings, 'inspectAny' | 'minConfidence' | 'filters'>;
  /** the page being annotated */
  page: { key: string; title: string };
  components: ComponentView[];
  /** examples to compute suggestions from */
  learned: LearnedExample[];
}

/** A guess shown in the panel; the content script owns the element. */
export interface SuggestionItem {
  id: string;
  name: string;
  variant?: string;
  confidence: Confidence;
  score: number;
  tag: string;
  text?: string;
}

/** What the content script sends to create a component. */
export interface ComponentDraft {
  name: string;
  variant?: string;
  contentArea?: boolean;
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
  | { type: 'component:update'; id: string; name: string; variant?: string; contentArea?: boolean }
  | { type: 'property:add'; componentId: string; property: PropertyInput }
  | { type: 'property:delete'; componentId: string; propertyId: string }
  | { type: 'property:apply'; fromId: string; toIds: string[] }
  | { type: 'component:delete'; id: string }
  | { type: 'component:stale'; stale: string[]; fresh: string[] }
  | { type: 'suggestions'; items: SuggestionItem[] };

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
  | { type: 'parts'; id: string }
  | { type: 'suggestion'; action: 'accept' | 'reject'; ids: string[] }
  | { type: 'highlight'; id: string | null }
  | { type: 'exportPrepare' }
  | { type: 'exportScroll'; y: number; hideFixed: boolean }
  | { type: 'exportRestore' };

/** One annotation as it sits on the page right now, in page (document) pixels. */
export interface ExportItem {
  /** component id, or `${componentId}|${propertyId}` for a part */
  id: string;
  kind: 'area' | 'component' | 'part';
  name: string;
  rect: Rect;
}

/** What the content script reports before the page is captured. */
export interface ExportPrep {
  width: number;
  height: number;
  /** viewport size in CSS pixels */
  viewport: { w: number; h: number };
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
  /** an export is running */
  exporting: boolean;
}

export type PanelMsg =
  | { type: 'panel:getState'; tabId?: number }
  | { type: 'panel:setSelecting'; tabId: number; on: boolean }
  | { type: 'panel:setSettings'; settings: Partial<Settings> }
  | { type: 'panel:renameComponent'; key: string; id: string; name: string }
  | { type: 'panel:deleteComponent'; key: string; id: string }
  | { type: 'panel:setVariant'; key: string; id: string; variant: string }
  | { type: 'panel:setContentArea'; key: string; id: string; contentArea: boolean }
  | {
      type: 'panel:renameProperty';
      key: string;
      id: string;
      propertyId: string;
      name?: string;
      propertyType?: PropertyType;
    }
  | { type: 'panel:deleteProperty'; key: string; id: string; propertyId: string }
  | { type: 'panel:labelParts'; tabId: number; id: string }
  | { type: 'panel:setParent'; key: string; id: string; parentId: string | null }
  | { type: 'panel:resetLearned'; origin: string }
  | { type: 'panel:suggestion'; tabId: number; action: 'accept' | 'reject'; ids: string[] }
  | { type: 'panel:highlight'; tabId: number; id: string | null }
  | { type: 'panel:clear'; key: string }
  | { type: 'panel:rescan'; tabId: number }
  /** capture the whole page with the annotations drawn on it and save it with a JSON file */
  | { type: 'panel:export'; tabId?: number; returnData?: boolean };

export interface ExportResult {
  png: string;
  json: string;
  width: number;
  height: number;
  /** set when the page was taller than the image limit and was scaled down */
  scale: number;
  /** only when asked for (tests): the files as data URLs */
  data?: { png: string; json: string };
}

export interface PanelReply {
  ok?: boolean;
  error?: string;
  state?: PanelState;
  export?: ExportResult;
}

export const MAP_CHANGED = 'event:mapChanged';

export type { ComponentInstance };
