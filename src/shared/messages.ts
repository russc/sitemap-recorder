/**
 * Everything that travels between the three parts of the extension:
 * content script <-> service worker <-> side panel.
 */
import type { Confidence } from './signature';
import type { Signature } from './signature';
import type { PropertyInput } from './map/properties';
import type {
  ComponentInstance,
  ComponentProperty,
  DesignSystemComponent,
  LearnedExample,
  PageKind,
  PageNode,
  PropertyType,
  Rect,
  Rules,
  Selector,
  SiteMap,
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
  /** share learned examples between sites (off: each site learns separately) */
  shareLearning: boolean;
  /** allow selecting any element, not just candidates */
  inspectAny: boolean;
  /** lowest confidence at which suggestions are shown */
  minConfidence: Confidence;
  filters: CandidateFilters;
}

export const DEFAULT_SETTINGS: Settings = {
  forceOpenShadow: false,
  shareLearning: false,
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
  container?: boolean;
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
  /** the page (or overlay) components are being added to, null if it is not in the map yet */
  page: { id: string; name: string; kind: PageKind } | null;
  components: ComponentView[];
  /** examples to compute suggestions from */
  learned: LearnedExample[];
  /** every name in use, for autocomplete */
  names: string[];
  /** variants already used, by name key, for autocomplete */
  variants: Record<string, string[]>;
  /** property names already used on any component, for autocomplete */
  propertyNames: string[];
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
  container?: boolean;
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
  | { type: 'component:update'; id: string; name: string; variant?: string; container?: boolean }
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
  | { type: 'measure'; selectors: Selector[] }
  | { type: 'prepareShot' }
  | { type: 'restoreShot' }
  | { type: 'rescan' }
  | { type: 'parts'; id: string }
  | { type: 'suggestion'; action: 'accept' | 'reject'; ids: string[] }
  | { type: 'highlight'; id: string | null };

// ---------------------------------------------------------------- side panel -> background

export interface PanelState {
  tab: { id: number; url: string; title: string; origin: string | null } | null;
  settings: Settings;
  selecting: boolean;
  map: SiteMap | null;
  /** the page this tab's URL belongs to, if it was added */
  page: PageNode | null;
  /** the page or overlay components are currently added to */
  working: PageNode | null;
  /** overlays that belong to `page`, to switch the working target */
  overlays: PageNode[];
  designSystem: DesignSystemComponent[];
  suggestions: SuggestionItem[];
  /** screenshots still waiting in the capture queue */
  shotsPending: number;
}

export interface AddPageRequest {
  tabId: number;
  name: string;
  kind: PageKind;
  parentId: string | null;
  position?: number;
}

export type PanelMsg =
  | { type: 'panel:getState'; tabId?: number }
  | { type: 'panel:setSelecting'; tabId: number; on: boolean }
  | { type: 'panel:setWorking'; tabId: number; pageId: string | null }
  | { type: 'panel:setSettings'; settings: Partial<Settings> }
  | ({ type: 'panel:addPage' } & AddPageRequest)
  | {
      type: 'panel:updatePage';
      origin: string;
      id: string;
      patch: Partial<Pick<PageNode, 'name' | 'notes' | 'requiresAuth'>>;
    }
  | { type: 'panel:repointPage'; origin: string; id: string; tabId: number }
  | { type: 'panel:movePage'; origin: string; id: string; parentId: string | null; index?: number }
  | { type: 'panel:deletePage'; origin: string; id: string; mode: 'cascade' | 'promote' }
  | { type: 'panel:setRoot'; origin: string; id: string }
  | { type: 'panel:recapturePage'; origin: string; id: string; tabId: number }
  | { type: 'panel:renameComponent'; origin: string; id: string; name: string }
  | { type: 'panel:renameName'; origin: string; from: string; to: string }
  | { type: 'panel:deleteComponent'; origin: string; id: string }
  | { type: 'panel:setVariant'; origin: string; id: string; variant: string }
  | { type: 'panel:setContainer'; origin: string; id: string; container: boolean }
  | {
      type: 'panel:renameProperty';
      origin: string;
      id: string;
      propertyId: string;
      name?: string;
      propertyType?: PropertyType;
    }
  | { type: 'panel:deleteProperty'; origin: string; id: string; propertyId: string }
  | { type: 'panel:labelParts'; tabId: number; id: string }
  | { type: 'panel:setParent'; origin: string; id: string; parentId: string | null }
  | { type: 'panel:recaptureComponent'; origin: string; id: string; tabId: number }
  | {
      type: 'panel:setOverride';
      origin: string;
      id: string;
      designSystemId: string | null | undefined;
    }
  | {
      type: 'panel:setMapping';
      origin: string;
      name: string;
      designSystemId: string | null | undefined;
    }
  | { type: 'panel:importDesignSystem'; text: string }
  | { type: 'panel:clearDesignSystem' }
  | { type: 'panel:deleteExample'; origin: string; id: string }
  | { type: 'panel:resetLearned'; origin: string }
  | { type: 'panel:suggestion'; tabId: number; action: 'accept' | 'reject'; ids: string[] }
  | { type: 'panel:highlight'; tabId: number; id: string | null }
  | { type: 'panel:setRules'; origin: string; rules: Rules }
  | { type: 'panel:import'; origin: string; map: SiteMap }
  | { type: 'panel:clear'; origin: string }
  | { type: 'panel:rescan'; tabId: number };

export interface PanelReply {
  ok?: boolean;
  error?: string;
  state?: PanelState;
  /** for imports and design-system loads: how many things were read */
  count?: number;
}

export const MAP_CHANGED = 'event:mapChanged';

export type { ComponentInstance };
