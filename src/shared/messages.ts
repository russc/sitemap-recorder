import type {
  Change,
  Coverage,
  ElementInput,
  Interrupt,
  InterruptHit,
  InterruptType,
  OverlayInfo,
  Rules,
  Selector,
  SiteMap,
  Ctx,
  MapNode,
} from './types';

export interface Settings {
  heatmap: boolean;
  forceOpenShadow: boolean;
  loggedIn: boolean;
}

export interface ContentConfig {
  recording: boolean;
  heatmap: boolean;
  interrupts: Interrupt[];
}

// ---------------------------------------------------------------- content -> background

export interface SnapshotPayload {
  url: string;
  title: string;
  overlay: OverlayInfo | null;
  elements: ElementInput[];
  hasPassword: boolean;
  interrupts: InterruptHit[];
}

export type ElementAction = 'ignore' | 'unignore' | 'covered' | 'uncovered' | 'interrupt';

export type ContentMsg =
  | { type: 'hello' }
  | { type: 'snapshot'; snap: SnapshotPayload }
  | {
      type: 'click';
      el: ElementInput;
      interruptId?: string;
      point: { x: number; y: number };
      viewport: { w: number; h: number };
    }
  | {
      type: 'elementAction';
      action: ElementAction;
      el: ElementInput;
      interruptType?: InterruptType;
      interruptRoot?: Selector[];
      interruptLabel?: string;
    };

export interface ContentReply {
  config?: ContentConfig;
  coverage?: Coverage | null;
}

// ---------------------------------------------------------------- background -> content

export type ToContentMsg =
  | { type: 'config'; config: ContentConfig }
  | { type: 'coverage'; coverage: Coverage | null }
  | { type: 'prepareShot' }
  | { type: 'restoreShot' }
  | { type: 'rescan' };

// ---------------------------------------------------------------- side panel -> background

export interface PanelState {
  tab: { id: number; url: string; origin: string | null } | null;
  recording: boolean;
  settings: Settings;
  map: SiteMap | null;
  ctx: Ctx | null;
  coverage: Coverage | null;
  feed: Change[];
}

export type PanelMsg =
  | { type: 'panel:getState'; tabId?: number }
  | { type: 'panel:setRecording'; origin: string; on: boolean }
  | { type: 'panel:setSettings'; settings: Partial<Settings> }
  | {
      type: 'panel:patchElement';
      origin: string;
      elementId: string;
      patch: { ignored?: boolean; manualCovered?: boolean; blocked?: boolean };
    }
  | {
      type: 'panel:patchNode';
      origin: string;
      nodeId: string;
      patch: Partial<Pick<MapNode, 'name' | 'notes' | 'auth' | 'requiresAuth'>>;
    }
  | { type: 'panel:mergeNodes'; origin: string; srcId: string; dstId: string }
  | { type: 'panel:deleteNode'; origin: string; nodeId: string }
  | { type: 'panel:setRoot'; origin: string; nodeId: string }
  | { type: 'panel:recapture'; origin: string; nodeId: string }
  | { type: 'panel:setRules'; origin: string; rules: Rules }
  | { type: 'panel:deleteInterrupt'; origin: string; id: string }
  | { type: 'panel:import'; origin: string; map: SiteMap }
  | { type: 'panel:clear'; origin: string }
  | { type: 'panel:rescan' };

export interface PanelReply {
  ok?: boolean;
  error?: string;
  state?: PanelState;
}

export const MAP_CHANGED = 'event:mapChanged';
