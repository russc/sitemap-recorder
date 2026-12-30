/**
 * Select mode: let the user click any element and name it,
 * show suggestions learned from earlier labels.
 *
 * The page's own click handling is suppressed while this mode is on
 * (hold Shift to click through).
 */
import { hash } from '../shared/hash';
import { FLUSH_EVENT } from '../shared/hooks';
import { suggest } from '../shared/learning';
import type {
  ComponentDraft,
  ExportItem,
  ExportPrep,
  ContentReply,
  ContentSync,
  DraftSource,
  SuggestionItem,
} from '../shared/messages';
import { Confidence, Signature, similarity } from '../shared/signature';
import { componentTitle } from '../shared/types';
import { Candidate, CandidateFilters, findCandidates } from './candidates';
import {
  boxOf,
  buildSelectors,
  composedContains,
  composedParent,
  cssPath,
  isVisible,
  querySelectors,
  rectOf,
} from './dom';
import { signatureOfElement, textOfElement } from './features';
import { Box, Overlay } from './overlay';
import { resolveRelative } from './parts';
import { PartsMode, Send } from './parts-mode';
import type { PopoverResult } from './popover';

interface Suggested {
  id: string;
  el: Element;
  name: string;
  variant?: string;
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
  private parts: PartsMode = new PartsMode({
    overlay: this.overlay,
    send: (msg) => this.send(msg),
    sync: () => this.sync,
    applyReply: (reply) => this.applyReply(reply),
    flash: (text) => this.flash(text),
    redraw: () => this.schedule(),
    resolved: () => this.resolved,
  });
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
      this.parts.exit();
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

  /** Start labelling the parts of an existing component (from the side panel). */
  labelParts(id: string) {
    this.parts.startFor(id);
  }

  highlight(id: string | null) {
    this.highlightId = id;
    const el = id ? (this.resolved.get(id) ?? this.suggestions.find((s) => s.id === id)?.el) : null;
    el?.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'smooth' });
    this.schedule();
  }

  // ---------------------------------------------------------------- export

  private savedScroll: { x: number; y: number } | null = null;
  private hiddenFixed: { el: HTMLElement; visibility: string; priority: string }[] = [];

  /** Where every mark is on the page right now (page pixels), plus the page size. Hides the overlay. */
  exportPrepare(): ExportPrep {
    this.overlay.popover.close();
    this.overlay.setHidden(true);
    this.savedScroll = { x: window.scrollX, y: window.scrollY };

    const items: ExportItem[] = [];
    const rectOf = (el: Element) => {
      const box = boxOf(el);
      return {
        x: box.left + window.scrollX,
        y: box.top + window.scrollY,
        w: box.width,
        h: box.height,
      };
    };
    for (const view of this.sync?.components ?? []) {
      const el = querySelectors(view.selectors);
      if (!el || similarity(signatureOfElement(el), view.signature) < MIN_RESOLVE_SIMILARITY)
        continue;
      items.push({
        id: view.id,
        kind: view.contentArea ? 'area' : 'component',
        name: view.name,
        rect: rectOf(el),
      });
      for (const property of view.properties ?? []) {
        const part = resolveRelative(el, property.path);
        if (part) {
          items.push({
            id: `${view.id}|${property.id}`,
            kind: 'part',
            name: property.name,
            rect: rectOf(part),
          });
        }
      }
    }

    const doc = document.documentElement;
    const body = document.body;
    return {
      width: Math.max(doc.scrollWidth, body?.scrollWidth ?? 0, window.innerWidth),
      height: Math.max(doc.scrollHeight, body?.scrollHeight ?? 0, window.innerHeight),
      viewport: { w: window.innerWidth, h: window.innerHeight },
      scrollX: window.scrollX,
      scrollY: window.scrollY,
      items,
    };
  }

  /**
   * Scrolls to `y` and waits for the page to settle; returns where it actually is.
   * From the second picture on, fixed and sticky elements are hidden so they do not repeat.
   */
  async exportScroll(y: number, hideFixed: boolean): Promise<number> {
    if (hideFixed && !this.hiddenFixed.length) {
      const hide = (root: ParentNode) => {
        for (const el of root.querySelectorAll<HTMLElement>('*')) {
          if (el.shadowRoot) hide(el.shadowRoot);
          const position = getComputedStyle(el).position;
          if (position !== 'fixed' && position !== 'sticky') continue;
          this.hiddenFixed.push({
            el,
            visibility: el.style.getPropertyValue('visibility'),
            priority: el.style.getPropertyPriority('visibility'),
          });
          el.style.setProperty('visibility', 'hidden', 'important');
        }
      };
      hide(document.body);
    }
    window.scrollTo({ left: 0, top: y, behavior: 'instant' });
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    await new Promise((resolve) => setTimeout(resolve, 250)); // lazy images and animations
    return window.scrollY;
  }

  exportRestore() {
    for (const { el, visibility, priority } of this.hiddenFixed) {
      if (visibility) el.style.setProperty('visibility', visibility, priority);
      else el.style.removeProperty('visibility');
    }
    this.hiddenFixed = [];
    if (this.savedScroll) {
      const { x, y } = this.savedScroll;
      window.scrollTo({ left: x, top: y, behavior: 'instant' });
    }
    this.savedScroll = null;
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
    this.parts.refresh();
    this.schedule();
  }

  /** Finds the elements of the components saved for this page and reports ones that went missing. */
  private resolveComponents() {
    this.resolved.clear();
    this.resolvedIds.clear();
    const stale: string[] = [];
    const fresh: string[] = [];

    for (const view of this.sync?.components ?? []) {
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
    const minimum = this.sync?.settings.minConfidence ?? 'medium';
    this.suggestions = [];
    this.suggestionByEl.clear();

    for (const candidate of this.candidates) {
      if (this.resolvedIds.has(candidate.el)) continue;
      const guess = suggest(learned, candidate.signature);
      if (!guess || (minimum === 'high' && guess.confidence !== 'high')) continue;
      if (this.rejected.get(candidate.el)?.has(guess.name.toLowerCase())) continue;
      const item: Suggested = {
        id: 'sg' + hash(cssPath(candidate.el)),
        el: candidate.el,
        name: guess.name,
        variant: guess.variant,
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
    if (this.parts.active) {
      this.overlay.draw(this.parts.boxes());
      this.overlay.setHud(this.parts.hud() + this.flashHtml());
      return;
    }
    const boxes: Box[] = [];
    const add = (box: Box | null) => box && boxes.push(box);

    for (const [id, el] of this.resolved) {
      const view = this.sync?.components.find((v) => v.id === id);
      add(
        this.boxFor(
          el,
          id === this.highlightId ? 'highlight' : 'selected',
          view ? componentTitle(view) : undefined,
        ),
      );
    }
    // labelled parts stay visible outside the labelling walk
    for (const [id, el] of this.resolved) {
      const properties = this.sync?.components.find((v) => v.id === id)?.properties ?? [];
      for (const property of properties) {
        const part = resolveRelative(el, property.path);
        if (part) add(this.boxFor(part, 'labeled', `${property.name} (${property.type})`));
      }
    }
    this.suggestions.forEach((s, index) => {
      const kind =
        s.id === this.highlightId
          ? 'highlight'
          : index === this.focusIndex
            ? 'focus'
            : 'suggestion';
      const title = s.variant ? `${s.name} (${s.variant})` : s.name;
      add(this.boxFor(s.el, kind, `${title}?`));
    });

    const current = this.target?.el ?? null;
    if (this.previewSimilar && current) {
      for (const el of this.findSimilar(current)) add(this.boxFor(el, 'similar'));
    }
    if (current) add(this.boxFor(current, 'hover', 'Selected'));
    else if (this.hovered)
      add(this.boxFor(this.hovered, 'hover', this.describeHover(this.hovered)));

    this.overlay.draw(boxes);
    this.overlay.setHud(this.hudHtml());
  }

  private describeHover(el: Element): string {
    const id = this.resolvedIds.get(el);
    const view = id ? this.sync?.components.find((c) => c.id === id) : undefined;
    if (view) return componentTitle(view);
    const suggestion = this.suggestionByEl.get(el);
    if (suggestion) return `Accept "${suggestion.name}"`;
    return crumbLabel(el);
  }

  private hudHtml(): string {
    if (!this.sync) return '';
    const named = this.resolved.size;
    const suggested = this.suggestions.length;
    const flash = this.flashHtml();
    const keys = suggested
      ? 'Tab: review suggestions &middot; Enter: accept &middot; Backspace: reject'
      : 'Click any element to name it &middot; &uarr;/&darr;: pick a larger/smaller one';
    return (
      `<b>Marking ${escapeHtml(this.sync.page.title || 'this page')}</b><br>` +
      `${named} named &middot; ${suggested} suggested<br>` +
      `<span class="muted">${keys}<br>Shift+click uses the page normally</span>${flash}`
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

  /** Any element can be picked: the one under the pointer, or a larger one after ArrowUp. */
  private pick(path: EventTarget[]): Pick | null {
    const chain = this.chain(path);
    if (!chain.length) return null;
    const el = chain[Math.min(this.up, chain.length - 1)];
    const id = this.resolvedIds.get(el);
    if (id) return { kind: 'selected', id, el };
    const suggestion = this.suggestionByEl.get(el);
    if (suggestion) return { kind: 'suggestion', suggestion, el };
    return { kind: 'any', el };
  }

  private onMove(event: MouseEvent) {
    if (!this.active || this.target) return;
    if (this.parts.active) return this.parts.move(event.composedPath());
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
    if (event.type !== 'click' || mouse.button !== 0) return;
    if (this.parts.active) return this.parts.click(event.composedPath());

    const picked = this.pick(event.composedPath());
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
    if (this.parts.active) {
      if (this.parts.key(event)) {
        event.preventDefault();
        event.stopImmediatePropagation();
      }
      return;
    }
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
    const drafts = items.map((s) => this.draftFor(s.el, s.name, s.variant ?? ''));
    await this.save(
      drafts,
      'suggestion',
      items.length === 1 ? `Saved "${items[0].name}"` : `Saved ${items.length} components`,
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

  private openNew(el: Element, preset?: { name: string; variant?: string }) {
    this.target = { el };
    const guess = preset ?? this.suggestionByEl.get(el);
    this.showPopover(guess?.name ?? '', guess?.variant ?? '');
  }

  private openEdit(id: string, el: Element) {
    this.target = { el, editId: id };
    const view = this.sync?.components.find((c) => c.id === id);
    this.showPopover(view?.name ?? '', view?.variant ?? '', !!view?.contentArea);
  }

  private showPopover(name: string, variant = '', contentArea = false) {
    const target = this.target!;
    const el = target.el;
    const box = boxOf(el);
    const editing = target.editId !== undefined;

    this.overlay.popover.open({
      mode: editing ? 'edit' : 'new',
      anchor: { x: box.left, y: box.top, w: box.width, h: box.height },
      name,
      variant,
      contentArea,
      partType: 'text',
      similarCount: editing ? 0 : this.findSimilar(el).length,
      onSimilarHover: (on) => {
        this.previewSimilar = on;
        this.schedule();
      },
      onSave: (result) => void this.submit(result, false),
      onNext: (result) => void this.submit(result, true),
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

  /** Save the component; with `thenParts`, go on to label the elements inside it. */
  private async submit({ name, similar, variant, contentArea }: PopoverResult, thenParts: boolean) {
    const target = this.target;
    if (!target) return;
    if (target.editId) {
      const reply = await this.send({
        type: 'component:update',
        id: target.editId,
        name,
        variant,
        contentArea,
      });
      const el = target.el;
      this.closePopover();
      this.applyReply(reply);
      this.flash(reply?.error ?? `Saved "${name}"`);
      if (thenParts && !reply?.error) this.parts.start(target.editId, el);
      return;
    }
    const el = target.el;
    const elements = [el, ...(similar ? this.findSimilar(el) : [])];
    this.closePopover();
    const reply = await this.save(
      elements.map((e) => this.draftFor(e, name, variant, contentArea)),
      'manual',
      elements.length === 1 ? `Saved "${name}"` : `Saved "${name}" on ${elements.length} elements`,
    );

    // "Save & label parts" goes on to the parts of the new component
    const ids = reply?.ids;
    if (thenParts && ids?.length) {
      const siblings = elements.slice(1).map((e, i) => ({ id: ids[i + 1], el: e }));
      this.parts.start(ids[0], el, siblings);
    }
  }

  private async remove(id: string) {
    const reply = await this.send({ type: 'component:delete', id });
    this.closePopover();
    this.applyReply(reply);
    this.flash('Component removed');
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

  private draftFor(el: Element, name: string, variant = '', contentArea = false): ComponentDraft {
    const parent = this.innermostComponentAround(el);
    const adoptIds = [...this.resolved]
      .filter(([id, inner]) => {
        if (inner === el || !composedContains(el, inner)) return false;
        const parentId = this.sync?.components.find((c) => c.id === id)?.parentId;
        const parentEl = parentId ? this.resolved.get(parentId) : undefined;
        return !parentEl || !composedContains(el, parentEl) || parentEl === el;
      })
      .map(([id]) => id);

    return {
      name,
      variant: variant || undefined,
      contentArea: contentArea || undefined,
      tag: el.localName,
      selectors: buildSelectors(el, textOfElement(el).slice(0, 40)),
      signature: signatureOfElement(el),
      rect: rectOf(el),
      text: textOfElement(el) || undefined,
      parentId: parent,
      adoptIds,
    };
  }

  /** The deepest existing component that contains `el`. */
  private innermostComponentAround(el: Element): string | undefined {
    let best: { id: string; el: Element } | undefined;
    for (const [id, other] of this.resolved) {
      if (other === el || !composedContains(other, el)) continue;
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
