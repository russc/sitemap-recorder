/**
 * Select mode: let the user click any element and name it,
 * show suggestions learned from earlier labels.
 *
 * The page's own click handling is suppressed while this mode is on
 * (hold Shift to click through).
 */
import { hash } from '../shared/hash';
import { FLUSH_EVENT } from '../shared/hooks';
import { blockForComponentName, componentLabels, propertyHintsFor } from '../shared/catalog';
import { isCatalogPropertyName } from '../shared/catalog-nest';
import { suggestMark } from '../shared/catalog-suggest';
import { suggest } from '../shared/learning';
import type {
  ComponentDraft,
  ContentMsg,
  ExportItem,
  ExportPrep,
  ContentReply,
  ContentSync,
  DraftSource,
  SuggestionItem,
} from '../shared/messages';
import { Confidence, Signature, similarity } from '../shared/signature';
import { KINDS, kindIconSvg } from '../shared/kinds';
import { componentTitle, type ElementKind } from '../shared/types';
import { Candidate, CandidateFilters, findCandidates } from './candidates';
import {
  type ExportScrollContext,
  detectExportScroller,
  exportPageRect,
  exportPageRectUnion,
  exportScrollClip,
  exportScrollTop,
  forEachElementDeep,
  isIonicShell,
  scrollExportTo,
} from './scroll-root';
import {
  boxOf,
  buildSelectors,
  composedContains,
  composedParent,
  cssPath,
  isVisible,
  querySelectors,
  rectOf,
  unionBoxOf,
} from './dom';
import { signatureOfElement, textOfElement } from './features';
import { Box, Overlay } from './overlay';
import type { PopoverResult } from './popover';

type Send = (msg: ContentMsg) => Promise<ContentReply | undefined>;

interface Suggested {
  id: string;
  el: Element;
  name: string;
  variant?: string;
  kind: ElementKind;
  confidence: Confidence;
  score: number;
  signature: Signature;
}

type Pick =
  | { kind: 'selected'; id: string; el: Element }
  | { kind: 'suggestion'; suggestion: Suggested; el: Element }
  | { kind: 'any'; el: Element };

/** What the popover is currently about. */
interface Target {
  el: Element;
  /** set when editing an existing component */
  editId?: string;
}

/** Looks as similar as this count as "the same kind of element" for name-all-similar. */
/** Suggestions look at every kind of candidate; nothing is outlined until it is suggested. */
const ALL_KINDS: CandidateFilters = {
  components: true,
  landmarks: true,
  repeated: true,
  controls: true,
};
const SIMILAR_THRESHOLD = 0.95;
const MIN_RESOLVE_SIMILARITY = 0.55;

const SUPPRESSED_EVENTS = [
  'click',
  'dblclick',
  'mousedown',
  'mouseup',
  'pointerdown',
  'pointerup',
  'auxclick',
  'contextmenu',
  'touchstart',
  'touchend',
  'dragstart',
] as const;

const escapeHtml = (text: string) =>
  text.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

export class SelectMode {
  private overlay = new Overlay();
  private sync: ContentSync | null = null;
  private active = false;

  private candidates: Candidate[] = [];
  /** existing components that were found on the page */
  private resolved = new Map<string, Element>();
  private resolvedIds = new Map<Element, string>();
  private suggestions: Suggested[] = [];
  private suggestionByEl = new Map<Element, Suggested>();
  /** suggestions rejected in this page view (the learned data catches up after the next sync) */
  private rejected = new WeakMap<Element, Set<string>>();

  private hovered: Element | null = null;
  /** the innermost element under the pointer, and how many levels up the pick has been moved */
  private under: Element | null = null;
  private up = 0;
  private lastPath: EventTarget[] = [];
  private focusIndex = -1;
  private highlightId: string | null = null;
  private target: Target | null = null;
  private previewSimilar = false;
  private flashText = '';
  private flashTimer: ReturnType<typeof setTimeout> | undefined;

  private scanTimer: ReturnType<typeof setTimeout> | undefined;
  private frame = 0;
  private lastSuggestionJson = '';

  constructor(private send: Send) {
    for (const type of SUPPRESSED_EVENTS)
      window.addEventListener(type, (e) => this.onPointer(e), true);
    window.addEventListener('mousemove', (e) => this.onMove(e), true);
    window.addEventListener('keydown', (e) => this.onKey(e), true);
    window.addEventListener('scroll', () => this.schedule(), true);
    window.addEventListener('resize', () => this.schedule());
    new MutationObserver(() => this.scheduleScan()).observe(document, {
      subtree: true,
      childList: true,
      attributes: true,
    });
    setInterval(() => this.active && this.scheduleScan(100), 2000);
  }

  // ---------------------------------------------------------------- sync from the service worker

  applySync(sync: ContentSync) {
    const wasActive = this.active;
    this.sync = sync;
    this.active = sync.selecting;
    this.overlay.setEnabled(this.active);
    if (!this.active) {
      this.target = null;
      this.suggestions = [];
      this.lastSuggestionJson = '';
      return;
    }
    if (!wasActive) this.hovered = null;
    this.scheduleScan(wasActive ? 50 : 100);
  }

  rescan() {
    this.scheduleScan(0);
  }

  highlight(id: string | null, scroll = false) {
    this.highlightId = id;
    if (scroll && id) {
      const view = this.sync?.components.find((c) => c.id === id);
      let el = this.resolved.get(id) ?? this.suggestions.find((s) => s.id === id)?.el;
      if (!el && view?.kind === 'area') {
        el = this.outlineElements(view)[0];
      }
      el?.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'smooth' });
    }
    this.schedule();
  }

  // ---------------------------------------------------------------- export

  private savedScroll: { x: number; y: number } | null = null;
  private savedScrollerTop: number | null = null;
  private scrollCtx: ExportScrollContext | null = null;
  /** fixed/sticky chrome seen at the top (from scroll 0); kept hidden on every later tile */
  private pinnedChrome = new Set<HTMLElement>();
  private hiddenFixed: {
    el: HTMLElement;
    display: string;
    displayPriority: string;
  }[] = [];

  /**
   * Where every mark is on the page (page pixels), plus the page size. Hides the overlay.
   * Sticky/fixed header chrome is removed for the whole capture so marks and tiles share the
   * same layout; rects are measured after that chrome is hidden at scroll 0.
   */
  async exportPrepare(): Promise<ExportPrep> {
    try {
      return await this.prepareExport();
    } catch (error) {
      this.exportRestore();
      throw error;
    }
  }

  private async prepareExport(): Promise<ExportPrep> {
    this.overlay.popover.close();
    this.overlay.setHidden(true);
    this.savedScroll = { x: window.scrollX, y: window.scrollY };
    this.scrollCtx = await detectExportScroller();
    this.savedScrollerTop = this.scrollCtx.scrollEl?.scrollTop ?? null;
    await this.scrollAndSettle(0, this.scrollCtx.ionHost ? 700 : 500);
    this.catalogPinnedChrome();
    await this.applyExportChromeHiding();

    const items: ExportItem[] = [];
    const views = this.sync?.components ?? [];
    for (const view of views) {
      if (view.kind === 'area') {
        const outline = exportPageRectUnion(this.outlineElements(view), this.scrollCtx);
        if (outline.w < 2 || outline.h < 2) continue;
        let rect = { x: outline.x, y: outline.y, w: outline.w, h: outline.h };
        const pad = SelectMode.GROUPING_OUTLINE_PAD;
        rect = { x: rect.x - pad, y: rect.y - pad, w: rect.w + pad * 2, h: rect.h + pad * 2 };
        items.push({
          id: view.id,
          kind: view.kind,
          name: view.name,
          variant: view.variant,
          rect,
        });
        continue;
      }
      const el = querySelectors(view.selectors);
      if (!el || similarity(signatureOfElement(el), view.signature) < MIN_RESOLVE_SIMILARITY)
        continue;
      const outline = exportPageRect(el, this.scrollCtx);
      const rect = { x: outline.x, y: outline.y, w: outline.w, h: outline.h };
      items.push({
        id: view.id,
        kind: view.kind,
        name: view.name,
        variant: view.variant,
        rect,
      });
    }

    const clip = exportScrollClip(this.scrollCtx);
    return {
      width: clip?.w ?? this.scrollCtx.pageWidth,
      height: this.scrollCtx.pageHeight,
      viewport: { w: window.innerWidth, h: window.innerHeight },
      clip: clip ?? undefined,
      scrollX: this.scrollCtx.scrollEl?.scrollLeft ?? window.scrollX,
      scrollY: exportScrollTop(this.scrollCtx),
      items,
    };
  }

  /** Scrolls to `y`, hides header chrome, and waits for the page to settle. */
  async exportScroll(y: number): Promise<number> {
    if (!this.scrollCtx) throw new Error('export scroll without prepare');
    await this.scrollAndSettle(y, this.scrollCtx.ionHost ? 450 : 350);
    await this.applyExportChromeHiding();
    return exportScrollTop(this.scrollCtx);
  }

  private async waitForPaint() {
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    await new Promise((resolve) => setTimeout(resolve, 50));
  }

  /** Every fixed/sticky element on the page (and in open shadow roots), including html and body. */
  private forEachElement(fn: (el: HTMLElement) => void) {
    const walk = (root: ParentNode) => {
      if (root instanceof HTMLElement) fn(root);
      if (root instanceof HTMLElement && root.shadowRoot) walk(root.shadowRoot);
      for (const child of root.children) walk(child);
    };
    walk(document.documentElement);
  }

  private isPinned(el: HTMLElement) {
    const position = getComputedStyle(el).position;
    return position === 'fixed' || position === 'sticky';
  }

  private looksLikeHeaderChrome(el: HTMLElement, s = getComputedStyle(el)) {
    const z = Number.isFinite(Number(s.zIndex)) ? Number(s.zIndex) : 0;
    return (
      el.tagName === 'HEADER' ||
      el.tagName === 'NAV' ||
      el.getAttribute('role') === 'banner' ||
      el.getAttribute('role') === 'navigation' ||
      z >= 100
    );
  }

  private isViewportTopBand(el: HTMLElement) {
    const r = el.getBoundingClientRect();
    if (r.width < window.innerWidth * 0.55 || r.height < 24 || r.height > 320) return false;
    if (r.top > 8 || r.bottom < 16) return false;
    return this.looksLikeHeaderChrome(el) || this.isPinned(el);
  }

  /** At scroll 0: remember the nav chrome that would repeat on later tiles. */
  private catalogPinnedChrome() {
    this.pinnedChrome.clear();
    this.forEachElement((el) => {
      if (this.isPinned(el) || this.isViewportTopBand(el)) this.pinnedChrome.add(el);
    });
  }

  private async applyExportChromeHiding() {
    const ionic = isIonicShell();
    for (let pass = 0; pass < 6; pass++) {
      this.rehidePinnedChrome();
      const a = this.hideNewPinnedChrome(ionic);
      const b = ionic ? this.hideIonicChrome() : this.hideViewportTopChrome();
      if (!a && !b) break;
      await new Promise((resolve) => setTimeout(resolve, 120));
    }
    await this.waitForPaint();
  }

  /** Ionic shell: hide tab bar / header chrome only (avoid blanking ion-content). */
  private hideIonicChrome(): boolean {
    let hidden = false;
    forEachElementDeep(document.documentElement, (el) => {
      const tag = el.localName;
      if (tag !== 'ion-header' && tag !== 'ion-footer' && tag !== 'ion-tab-bar') return;
      this.hidePinnedElement(el);
      hidden = true;
    });
    return hidden;
  }

  private hiddenSet() {
    return new Set(this.hiddenFixed.map((h) => h.el));
  }

  private isExportProtected(el: HTMLElement) {
    const tag = el.localName;
    return (
      tag === 'html' ||
      tag === 'body' ||
      tag === 'ion-app' ||
      tag === 'ion-content' ||
      tag === 'ion-router-outlet' ||
      tag === 'ion-page' ||
      tag === 'ion-tabs' ||
      el.classList.contains('ion-page')
    );
  }

  private hidePinnedElement(el: HTMLElement) {
    if (this.isExportProtected(el) || this.hiddenSet().has(el)) return;
    this.hiddenFixed.push({
      el,
      display: el.style.getPropertyValue('display'),
      displayPriority: el.style.getPropertyPriority('display'),
    });
    el.style.setProperty('display', 'none', 'important');
    this.pinnedChrome.add(el);
  }

  private rehidePinnedChrome() {
    for (const el of this.pinnedChrome) {
      if (el.isConnected) this.hidePinnedElement(el);
    }
  }

  /**
   * Some sites pin the nav with transforms or high z-index instead of fixed/sticky.
   * On tiles below the top, hide a full-width bar flush with the viewport top.
   */
  private hideViewportTopChrome(): boolean {
    const already = this.hiddenSet();
    const candidates: HTMLElement[] = [];
    this.forEachElement((el) => {
      if (this.isExportProtected(el) || already.has(el) || !this.isViewportTopBand(el)) return;
      candidates.push(el);
    });
    const outer = candidates.filter(
      (el) => !candidates.some((other) => other !== el && other.contains(el)),
    );
    for (const el of outer) this.hidePinnedElement(el);
    return outer.length > 0;
  }

  /** Hides fixed/sticky elements not hidden yet. */
  private hideNewPinnedChrome(skipInsideIonContent = false): boolean {
    const already = this.hiddenSet();
    let hidden = false;
    this.forEachElement((el) => {
      if (already.has(el) || !this.isPinned(el)) return;
      if (skipInsideIonContent && el.closest('ion-content')) return;
      this.hidePinnedElement(el);
      hidden = true;
    });
    return hidden;
  }

  /** Scrolls to `y`, then waits for lazy images, animations and headers that slide in or out. */
  private async scrollAndSettle(y: number, wait: number): Promise<number> {
    await scrollExportTo(this.scrollCtx, y);
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    await new Promise((resolve) => setTimeout(resolve, wait));
    return exportScrollTop(this.scrollCtx);
  }

  exportRestore() {
    for (const { el, display, displayPriority } of this.hiddenFixed) {
      if (display) el.style.setProperty('display', display, displayPriority);
      else el.style.removeProperty('display');
    }
    this.hiddenFixed = [];
    this.pinnedChrome.clear();
    const scrollEl = this.scrollCtx?.scrollEl;
    const ionHost = this.scrollCtx?.ionHost;
    if (ionHost?.scrollToPoint && this.savedScrollerTop !== null) {
      void ionHost.scrollToPoint(0, this.savedScrollerTop, 0);
    } else if (scrollEl && this.savedScrollerTop !== null) {
      scrollEl.scrollTop = this.savedScrollerTop;
    }
    if (this.savedScroll) {
      const { x, y } = this.savedScroll;
      window.scrollTo({ left: x, top: y, behavior: 'instant' });
    }
    this.savedScroll = null;
    this.savedScrollerTop = null;
    this.scrollCtx = null;
    this.overlay.setHidden(false);
  }

  // ---------------------------------------------------------------- scanning

  private scheduleScan(delay = 350) {
    if (!this.active) return;
    clearTimeout(this.scanTimer);
    this.scanTimer = setTimeout(() => this.scan(), delay);
  }

  private scan() {
    if (!this.active || !this.sync) return;
    document.dispatchEvent(new CustomEvent(FLUSH_EVENT));

    this.candidates = findCandidates(ALL_KINDS);
    this.resolveComponents();
    this.computeSuggestions();
    this.reportSuggestions();
    this.schedule();
  }

  /** Finds the elements of the components saved for this page and reports ones that went missing. */
  private resolveComponents() {
    this.resolved.clear();
    this.resolvedIds.clear();
    const stale: string[] = [];
    const fresh: string[] = [];

    for (const view of this.sync?.components ?? []) {
      const css = view.selectors.find((s) => s.type === 'css')?.value;
      if (view.kind === 'area' && css?.startsWith('sitemap-grouping:')) continue;
      const el = querySelectors(view.selectors);
      const matches =
        !!el && similarity(signatureOfElement(el), view.signature) >= MIN_RESOLVE_SIMILARITY;
      if (el && matches) {
        this.resolved.set(view.id, el);
        this.resolvedIds.set(el, view.id);
        if (view.stale) fresh.push(view.id);
      } else if (!view.stale) {
        stale.push(view.id);
      }
    }
    if (stale.length || fresh.length) void this.send({ type: 'component:stale', stale, fresh });
  }

  private computeSuggestions() {
    const learned = this.sync?.learned ?? [];
    const catalog = this.sync?.catalog ?? null;
    const minimum = this.sync?.settings.minConfidence ?? 'medium';
    this.suggestions = [];
    this.suggestionByEl.clear();

    for (const candidate of this.candidates) {
      if (this.resolvedIds.has(candidate.el)) continue;
      const parentComponentName = this.parentComponentNameFor(candidate.el);
      const guess = suggestMark(learned, catalog, candidate.signature, { parentComponentName });
      if (!guess || guess.kind === 'area' || (minimum === 'high' && guess.confidence !== 'high'))
        continue;
      if (this.rejected.get(candidate.el)?.has(guess.name.toLowerCase())) continue;
      const item: Suggested = {
        id: 'sg' + hash(cssPath(candidate.el)),
        el: candidate.el,
        name: guess.name,
        variant: guess.variant,
        kind: guess.kind ?? 'component',
        confidence: guess.confidence,
        score: guess.score,
        signature: candidate.signature,
      };
      this.suggestions.push(item);
      this.suggestionByEl.set(candidate.el, item);
      if (this.suggestions.length >= 200) break;
    }
    if (this.focusIndex >= this.suggestions.length) this.focusIndex = -1;
  }

  private reportSuggestions() {
    const items: SuggestionItem[] = this.suggestions.map((s) => ({
      id: s.id,
      name: s.name,
      variant: s.variant,
      kind: s.kind,
      confidence: s.confidence,
      score: Math.round(s.score * 100) / 100,
      tag: s.el.localName,
      text: textOfElement(s.el) || undefined,
    }));
    const json = JSON.stringify(items);
    if (json === this.lastSuggestionJson) return;
    this.lastSuggestionJson = json;
    void this.send({ type: 'suggestions', items });
  }

  // ---------------------------------------------------------------- drawing

  private schedule() {
    if (!this.active || this.frame) return;
    this.frame = requestAnimationFrame(() => {
      this.frame = 0;
      this.render();
    });
  }

  /** Marks nested under a grouping in the tree (via Inside). */
  private nestedUnderGrouping(groupId: string): string[] {
    const out: string[] = [];
    const walk = (parentId: string) => {
      for (const c of this.sync?.components ?? []) {
        if (c.parentId === parentId && c.id !== groupId) {
          out.push(c.id);
          walk(c.id);
        }
      }
    };
    walk(groupId);
    return out;
  }

  /** Elements whose boxes form a grouping outline (self, nested marks, DOM-contained marks). */
  private outlineElements(view: { id: string; kind: ElementKind }): Element[] {
    const primary = this.resolved.get(view.id);
    if (view.kind !== 'area') return primary ? [primary] : [];
    const els: Element[] = primary ? [primary] : [];
    const seen = new Set<string>([view.id]);
    const push = (id: string) => {
      if (seen.has(id)) return;
      const el = this.resolved.get(id);
      if (!el) return;
      seen.add(id);
      els.push(el);
    };
    for (const id of this.nestedUnderGrouping(view.id)) push(id);
    if (primary) {
      for (const [id, inner] of this.resolved) {
        if (seen.has(id)) continue;
        if (!composedContains(primary, inner)) continue;
        const kind = this.sync?.components.find((c) => c.id === id)?.kind;
        if (kind === 'property' || kind === 'area') continue;
        push(id);
      }
    }
    return els;
  }

  private static readonly GROUPING_OUTLINE_PAD = 6;

  private boxForGrouping(
    view: { id: string; kind: ElementKind; name: string; variant?: string },
    kind: Box['kind'],
  ): Box | null {
    const els =
      view.kind === 'area' ? this.outlineElements(view) : [this.resolved.get(view.id)!].filter(Boolean);
    const union = unionBoxOf(els);
    if (!union || union.width < 2 || union.height < 2) return null;
    const pad = view.kind === 'area' ? SelectMode.GROUPING_OUTLINE_PAD : 0;
    const x = union.left - pad;
    const y = union.top - pad;
    const w = union.width + pad * 2;
    const h = union.height + pad * 2;
    if (y + h < 0 || x + w < 0 || y > window.innerHeight || x > window.innerWidth) return null;
    return {
      x,
      y,
      w,
      h,
      kind,
      label: componentTitle(view),
    };
  }

  private boxFor(el: Element, kind: Box['kind'], label?: string): Box | null {
    if (!el.isConnected) return null;
    const r = boxOf(el);
    if (r.width < 2 || r.height < 2) return null;
    if (r.bottom < 0 || r.right < 0 || r.top > window.innerHeight || r.left > window.innerWidth)
      return null;
    return { x: r.left, y: r.top, w: r.width, h: r.height, kind, label };
  }

  private render() {
    if (!this.active) return;
    const boxes: Box[] = [];
    const add = (box: Box | null) => box && boxes.push(box);

    const views = this.sync?.components ?? [];
    for (const kind of ['component', 'property', 'area'] as ElementKind[]) {
      for (const view of views.filter((v) => v.kind === kind)) {
        if (kind !== 'area' && !this.resolved.has(view.id)) continue;
        const box = this.boxForGrouping(view, view.id === this.highlightId ? 'highlight' : kind);
        if (box) add({ ...box, icon: kind });
      }
    }
    const hoveredSuggestion = this.hovered ? this.suggestionFor(this.hovered) : undefined;
    this.suggestions.forEach((s, index) => {
      const kind =
        s.id === this.highlightId
          ? 'highlight'
          : index === this.focusIndex || hoveredSuggestion === s
            ? 'focus'
            : 'suggestion';
      const title = componentTitle(s);
      const box = this.boxFor(s.el, kind, `${title}?`);
      if (box) add({ ...box, icon: s.kind });
    });

    const current = this.target?.el ?? null;
    if (this.previewSimilar && current) {
      for (const el of this.findSimilar(current)) add(this.boxFor(el, 'similar'));
    }
    if (current) add(this.boxFor(current, 'hover', 'Selected'));
    else if (this.hovered && !hoveredSuggestion)
      add(this.boxFor(this.hovered, 'hover', this.describeHover(this.hovered)));

    this.overlay.draw(boxes);
    this.overlay.setHud(this.hudHtml());
  }

  private describeHover(el: Element): string {
    const id = this.resolvedIds.get(el);
    const view = id ? this.sync?.components.find((c) => c.id === id) : undefined;
    if (view) return componentTitle(view);
    const suggestion = this.suggestionFor(el);
    if (suggestion) return `Click: accept "${suggestion.name}" · right-click: reject`;
    return crumbLabel(el);
  }

  private hudHtml(): string {
    if (!this.sync) return '';
    const suggested = this.suggestions.length;
    const counts = (['area', 'component', 'property'] as ElementKind[])
      .map((kind) => {
        const n = (this.sync?.components ?? []).filter((c) => c.kind === kind).length;
        return `<span style="color:${KINDS[kind].color}">${kindIconSvg(kind, 12, KINDS[kind].color)} ${n}</span>`;
      })
      .join(' &middot; ');
    const keys = `Click any element and say what it is &middot; &uarr;/&darr;: larger/smaller${
      suggested
        ? '<br>On a suggestion: click accept &middot; right-click reject &middot; Tab/Enter/Backspace in keyboard review'
        : ''
    }`;
    return (
      `<b>Marking ${escapeHtml(this.sync.page.title || 'this page')}</b><br>` +
      `${counts}${suggested ? ` &middot; ${suggested} suggested` : ''}<br>` +
      `<span class="muted">${keys}<br>Shift+click uses the page normally</span>${this.flashHtml()}`
    );
  }

  private flashHtml(): string {
    return this.flashText ? `<br><span class="flash">${escapeHtml(this.flashText)}</span>` : '';
  }

  private flash(text: string) {
    this.flashText = text;
    clearTimeout(this.flashTimer);
    this.flashTimer = setTimeout(() => {
      this.flashText = '';
      this.schedule();
    }, 2500);
    this.schedule();
  }

  // ---------------------------------------------------------------- picking

  /** The elements under the pointer, innermost first, without the page root and our own overlay. */
  private chain(path: EventTarget[]): Element[] {
    const out: Element[] = [];
    for (const node of path) {
      if (!(node instanceof Element)) continue;
      if (this.overlay.isOwn(node)) return [];
      if (node.tagName === 'HTML' || node.tagName === 'BODY') continue;
      out.push(node);
    }
    return out;
  }

  /** Walk ancestors: suggestions are stored on the candidate root, not every inner node. */
  private suggestionFor(el: Element): Suggested | undefined {
    let node: Element | null = el;
    while (node) {
      const hit = this.suggestionByEl.get(node);
      if (hit) return hit;
      node = composedParent(node) as Element | null;
    }
    return undefined;
  }

  private markFor(el: Element): { id: string; el: Element } | undefined {
    let node: Element | null = el;
    while (node) {
      const id = this.resolvedIds.get(node);
      if (id) return { id, el: node };
      node = composedParent(node) as Element | null;
    }
    return undefined;
  }

  /**
   * Any element can be picked: innermost under the pointer, or a larger one after ArrowUp.
   * A parent component is only selected when it is the chosen chain step (or ArrowUp raised
   * onto it), so you can click inside a component to mark properties on its children.
   */
  private pick(path: EventTarget[]): Pick | null {
    const chain = this.chain(path);
    if (!chain.length) return null;
    const el = chain[Math.min(this.up, chain.length - 1)];
    const exactId = this.resolvedIds.get(el);
    if (exactId) return { kind: 'selected', id: exactId, el };
    if (this.up > 0) {
      const marked = this.markFor(el);
      if (marked) return { kind: 'selected', id: marked.id, el: marked.el };
    }
    const suggestion = this.suggestionFor(el);
    if (suggestion) return { kind: 'suggestion', suggestion, el: suggestion.el };
    return { kind: 'any', el };
  }

  private onMove(event: MouseEvent) {
    if (!this.active || this.target) return;
    this.lastPath = event.composedPath();
    const under = this.chain(this.lastPath)[0] ?? null;
    if (under !== this.under) {
      this.under = under;
      this.up = 0;
    }
    const picked = this.pick(this.lastPath);
    const el = picked?.el ?? null;
    if (el !== this.hovered) {
      this.hovered = el;
      this.schedule();
    }
  }

  private onPointer(event: Event) {
    if (!this.active) return;
    const mouse = event as MouseEvent;
    if (this.overlay.isOwn(event.target) || mouse.shiftKey) return; // popover, or "use the page"

    event.preventDefault();
    event.stopImmediatePropagation();

    const picked = this.pick(event.composedPath());
    if (event.type === 'contextmenu') {
      if (picked?.kind === 'suggestion') this.reject([picked.suggestion]);
      return;
    }
    if (event.type !== 'click' || mouse.button !== 0) return;

    if (!picked) {
      this.flash('Nothing selectable there.');
      return;
    }
    switch (picked.kind) {
      case 'selected':
        return this.openEdit(picked.id, picked.el);
      case 'suggestion':
        if (mouse.altKey) return this.openNew(picked.el, picked.suggestion);
        return this.accept([picked.suggestion]);
      default:
        return this.openNew(picked.el);
    }
  }

  // ---------------------------------------------------------------- keyboard flow for suggestions

  private onKey(event: KeyboardEvent) {
    if (!this.active || this.target) return;
    if (this.overlay.isOwn(event.target)) return;
    const typing = (event.target as Element | null)?.closest?.(
      'input,textarea,select,[contenteditable]',
    );
    if (typing) return;
    if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
      const size = this.chain(this.lastPath).length;
      if (!size) return;
      this.up = Math.max(0, Math.min(size - 1, this.up + (event.key === 'ArrowUp' ? 1 : -1)));
      this.hovered = this.pick(this.lastPath)?.el ?? null;
      event.preventDefault();
      event.stopImmediatePropagation();
      this.schedule();
      return;
    }
    if (!this.suggestions.length) return;

    const count = this.suggestions.length;
    switch (event.key) {
      case 'Tab':
        this.focusIndex = (this.focusIndex + (event.shiftKey ? -1 : 1) + count) % count;
        this.focusIndex = this.focusIndex < 0 ? count - 1 : this.focusIndex;
        this.reveal(this.suggestions[this.focusIndex].el);
        break;
      case 'Enter':
        if (this.focusIndex < 0) return;
        void this.accept([this.suggestions[this.focusIndex]]);
        break;
      case 'Backspace':
      case 'Delete':
        if (this.focusIndex < 0) return;
        this.reject([this.suggestions[this.focusIndex]]);
        break;
      case 'Escape':
        if (this.focusIndex < 0) return;
        this.focusIndex = -1;
        break;
      default:
        return;
    }
    event.preventDefault();
    event.stopImmediatePropagation();
    this.schedule();
  }

  private reveal(el: Element) {
    const box = boxOf(el);
    if (box.top < 0 || box.bottom > window.innerHeight) {
      el.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'smooth' });
    }
  }

  // ---------------------------------------------------------------- suggestions

  /** Called by the side panel (accept/reject from its list). */
  actOnSuggestions(action: 'accept' | 'reject', ids: string[]) {
    const chosen = this.suggestions.filter((s) => ids.includes(s.id));
    if (!chosen.length) return;
    if (action === 'accept') void this.accept(chosen);
    else this.reject(chosen);
  }

  private async accept(items: Suggested[]) {
    const drafts = items.map((s) => this.draftFor(s.el, s.name, s.kind, s.variant ?? ''));
    await this.save(
      drafts,
      'suggestion',
      items.length === 1 ? `Saved "${items[0].name}"` : `Saved ${items.length} elements`,
    );
  }

  private reject(items: Suggested[]) {
    for (const s of items) {
      const names = this.rejected.get(s.el) ?? new Set<string>();
      names.add(s.name.toLowerCase());
      this.rejected.set(s.el, names);
      void this.send({ type: 'component:reject', signature: s.signature, name: s.name });
    }
    this.focusIndex = -1;
    this.computeSuggestions();
    this.reportSuggestions();
    this.flash(
      items.length === 1
        ? `Won't suggest "${items[0].name}" here again`
        : `Rejected ${items.length}`,
    );
  }

  // ---------------------------------------------------------------- the naming popover

  private openNew(el: Element, preset?: { name: string; variant?: string; kind?: ElementKind }) {
    this.target = { el };
    const guess = preset ?? this.suggestionFor(el);
    const inside = this.innermostHolderAround(el);
    const defaultKind: ElementKind =
      guess?.kind ?? (inside && !preset ? 'property' : 'component');
    this.showPopover(guess?.name ?? '', guess?.variant ?? '', defaultKind, el);
  }

  private openEdit(id: string, el: Element) {
    this.target = { el, editId: id };
    void this.send({ type: 'mark:activate', id });
    const view = this.sync?.components.find((c) => c.id === id);
    this.showPopover(view?.name ?? '', view?.variant ?? '', view?.kind ?? 'component', el);
  }

  private showPopover(name: string, variant: string, kind: ElementKind, el: Element) {
    const target = this.target!;
    const box = boxOf(el);
    const editing = target.editId !== undefined;
    const catalog = this.sync?.catalog ?? null;
    const parentName = this.parentComponentNameFor(el);
    const fromLearned = suggest(this.sync?.learned ?? [], signatureOfElement(el))?.alternatives;
    const nameSuggestions =
      kind === 'property'
        ? [
            ...new Set([
              ...propertyHintsFor(catalog, parentName),
              ...(fromLearned ?? []),
            ]),
          ]
        : [...new Set([...componentLabels(catalog), ...(fromLearned ?? [])])];

    this.overlay.popover.open({
      editing,
      anchor: { x: box.left, y: box.top, w: box.width, h: box.height },
      name,
      variant,
      kind,
      nameSuggestions,
      catalogLoaded: !!catalog?.blocks.length,
      similarCount: editing || kind === 'area' ? 0 : this.findSimilar(el).length,
      onSimilarHover: (on) => {
        this.previewSimilar = on;
        this.schedule();
      },
      onSave: (result) => void this.submit(result),
      onDelete: editing ? () => void this.remove(target.editId!) : undefined,
      onCancel: () => this.closePopover(),
    });
    this.schedule();
  }

  private closePopover() {
    this.overlay.popover.close();
    this.target = null;
    this.previewSimilar = false;
    this.schedule();
  }

  /** Saves the element as what the popover says it is. */
  private async submit({ name, similar, variant, kind }: PopoverResult) {
    const target = this.target;
    if (!target) return;
    if (target.editId) {
      const reply = await this.send({
        type: 'component:update',
        id: target.editId,
        name,
        variant,
        kind,
      });
      this.closePopover();
      this.applyReply(reply);
      this.flash(reply?.error ?? `Saved "${name}"`);
      return;
    }
    const el = target.el;
    const elements = [el, ...(similar && kind !== 'area' ? this.findSimilar(el) : [])];
    this.closePopover();
    await this.save(
      elements.map((e) => this.draftFor(e, name, kind, variant)),
      'manual',
      elements.length === 1 ? `Saved "${name}"` : `Saved "${name}" on ${elements.length} elements`,
    );
  }

  private async remove(id: string) {
    const reply = await this.send({ type: 'component:delete', id });
    this.closePopover();
    this.applyReply(reply);
    this.flash('Removed');
  }

  private async save(drafts: ComponentDraft[], source: DraftSource, success: string) {
    const reply = await this.send({ type: 'component:add', drafts, source });
    this.applyReply(reply);
    this.flash(reply?.error ?? success);
    return reply;
  }

  private applyReply(reply?: ContentReply) {
    if (reply?.sync) this.applySync(reply.sync);
  }

  // ---------------------------------------------------------------- drafts and similar elements

  private draftFor(el: Element, name: string, kind: ElementKind, variant = ''): ComponentDraft {
    kind = this.resolveMarkKind(el, name, kind);
    const parent = kind === 'area' ? undefined : this.innermostHolderAround(el);
    // a property holds nothing, so it adopts nothing
    const adoptSet = new Set(
      (kind === 'property' ? [] : [...this.resolved])
        .filter(([id, inner]) => {
          if (inner === el || !composedContains(el, inner)) return false;
          const mark = this.sync?.components.find((c) => c.id === id);
          if (mark?.kind === 'area') return false;
          const parentId = mark?.parentId;
          const parentEl = parentId ? this.resolved.get(parentId) : undefined;
          return !parentEl || !composedContains(el, parentEl) || parentEl === el;
        })
        .map(([id]) => id),
    );
    if (kind === 'area') {
      for (const id of this.followingSiblingMemberIds(el) ?? []) {
        if (this.sync?.components.find((c) => c.id === id)?.kind !== 'area') adoptSet.add(id);
      }
    }

    return {
      name,
      variant: variant || undefined,
      kind,
      tag: el.localName,
      selectors: buildSelectors(el, textOfElement(el).slice(0, 40)),
      signature: signatureOfElement(el),
      rect: rectOf(el),
      text: textOfElement(el) || undefined,
      parentId: parent,
      adoptIds: adoptSet.size ? [...adoptSet] : undefined,
    };
  }

  /** Direct child of `ancestor` on the path down to `el` (for sibling order under a shared parent). */
  private directChildOf(ancestor: Element, el: Element): Element | null {
    let node: Element | null = el;
    while (node) {
      if (composedParent(node) === ancestor) return node;
      node = composedParent(node) as Element | null;
    }
    return null;
  }

  /** Following sibling marks under the same DOM parent (not earlier ones); nested via Inside. */
  private followingSiblingMemberIds(el: Element): string[] | undefined {
    const parent = composedParent(el);
    if (!parent) return undefined;
    const anchor = this.directChildOf(parent, el);
    if (!anchor) return undefined;
    const kids = [...parent.children];
    const anchorIdx = kids.indexOf(anchor);
    if (anchorIdx < 0) return undefined;
    const ids: string[] = [];
    for (const [id, other] of this.resolved) {
      if (other === el) continue;
      const otherAnchor = this.directChildOf(parent, other);
      if (!otherAnchor || otherAnchor === anchor) continue;
      const otherIdx = kids.indexOf(otherAnchor);
      if (otherIdx <= anchorIdx) continue;
      if (composedContains(el, other) || composedContains(other, el)) continue;
      const kind = this.sync?.components.find((c) => c.id === id)?.kind;
      if (kind === 'property' || kind === 'area') continue;
      ids.push(id);
    }
    return ids.length ? ids : undefined;
  }

  /** Catalog props stay properties under their component, not nested component cards. */
  private resolveMarkKind(el: Element, name: string, kind: ElementKind): ElementKind {
    if (kind === 'area') return kind;
    const catalog = this.sync?.catalog;
    const parentName = this.parentComponentNameFor(el);
    if (
      catalog &&
      parentName &&
      blockForComponentName(catalog, parentName) &&
      isCatalogPropertyName(catalog, parentName, name)
    ) {
      return 'property';
    }
    return kind;
  }

  private parentComponentNameFor(el: Element): string | undefined {
    const id = this.innermostHolderAround(el);
    if (!id) return undefined;
    return this.sync?.components.find((c) => c.id === id)?.name;
  }

  /** The deepest grouping or component that contains `el` (a property holds nothing). */
  private innermostHolderAround(el: Element): string | undefined {
    let best: { id: string; el: Element } | undefined;
    for (const [id, other] of this.resolved) {
      if (other === el || !composedContains(other, el)) continue;
      if (this.sync?.components.find((c) => c.id === id)?.kind === 'property') continue;
      if (!best || composedContains(best.el, other)) best = { id, el: other };
    }
    return best?.id;
  }

  /** Other elements that look like `el` and are not named yet. */
  private findSimilar(el: Element): Element[] {
    const signature = signatureOfElement(el);
    const parent = composedParent(el);
    const siblings = parent ? [...(parent.shadowRoot ? [] : parent.children)] : [];
    const pool = new Set<Element>([...this.candidates.map((c) => c.el), ...siblings]);
    const result: Element[] = [];
    for (const other of pool) {
      if (
        other === el ||
        this.resolvedIds.has(other) ||
        composedContains(other, el) ||
        composedContains(el, other)
      )
        continue;
      if (other.localName !== el.localName || !isVisible(other)) continue;
      if (similarity(signature, signatureOfElement(other)) >= SIMILAR_THRESHOLD) result.push(other);
      if (result.length >= 60) break;
    }
    return result;
  }
}

function crumbLabel(el: Element): string {
  const cls = [...el.classList].find((c) => !/\d|^ng-/.test(c));
  return el.localName + (cls ? '.' + cls : '');
}
