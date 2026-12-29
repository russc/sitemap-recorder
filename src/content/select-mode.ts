/**
 * Select mode: outline candidate components, let the user pick and name them,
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
  ComponentView,
  ContentMsg,
  ContentReply,
  ContentSync,
  DraftSource,
  MeasureReply,
  SuggestionItem,
} from '../shared/messages';
import { Confidence, Signature, similarity } from '../shared/signature';
import { Candidate, findCandidates } from './candidates';
import {
  boxOf,
  buildSelectors,
  composedContains,
  composedParent,
  cssPath,
  isTooBigForTarget,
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
  | { kind: 'candidate' | 'any'; el: Element };

/** What the popover is currently about. */
interface Target {
  /** the picked element and its ancestors, innermost first */
  chain: Element[];
  index: number;
  /** set when editing an existing component */
  editId?: string;
}

/** Looks as similar as this count as "the same kind of element" for name-all-similar. */
const SIMILAR_THRESHOLD = 0.95;
const MIN_RESOLVE_SIMILARITY = 0.55;
const MAX_CHAIN = 7;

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
  private candidateEls = new Set<Element>();
  /** existing components that were found on the page */
  private resolved = new Map<string, Element>();
  private resolvedIds = new Map<Element, string>();
  private suggestions: Suggested[] = [];
  private suggestionByEl = new Map<Element, Suggested>();
  /** suggestions rejected in this page view (the learned data catches up after the next sync) */
  private rejected = new WeakMap<Element, Set<string>>();

  private hovered: Element | null = null;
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

  /** Scroll the element into view and report its box, for the element screenshot. */
  async measure(selectors: ComponentView['selectors']): Promise<MeasureReply | undefined> {
    const el = querySelectors(selectors);
    if (!el) return undefined;
    const tall = boxOf(el).height > window.innerHeight * 0.9;
    el.scrollIntoView({ block: tall ? 'start' : 'center', inline: 'center', behavior: 'instant' });
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    await new Promise((resolve) => setTimeout(resolve, 60));
    const box = boxOf(el);
    return {
      rect: { x: box.x, y: box.y, w: box.width, h: box.height },
      viewport: { w: window.innerWidth, h: window.innerHeight },
    };
  }

  setHidden(hidden: boolean) {
    this.overlay.setHidden(hidden);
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

    this.candidates = findCandidates(this.sync.settings.filters);
    this.candidateEls = new Set(this.candidates.map((c) => c.el));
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

    for (const c of this.candidates) {
      if (this.resolvedIds.has(c.el) || this.suggestionByEl.has(c.el) || c.el === this.hovered)
        continue;
      add(this.boxFor(c.el, 'candidate'));
    }
    for (const [id, el] of this.resolved) {
      const name = this.sync?.components.find((v) => v.id === id)?.name;
      add(this.boxFor(el, id === this.highlightId ? 'highlight' : 'selected', name));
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

    const current = this.target ? this.target.chain[this.target.index] : null;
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
    if (id) return this.sync?.components.find((c) => c.id === id)?.name ?? el.localName;
    const suggestion = this.suggestionByEl.get(el);
    if (suggestion) return `Accept "${suggestion.name}"`;
    return crumbLabel(el);
  }

  private hudHtml(): string {
    if (!this.sync) return '';
    if (!this.sync.page) {
      return '<span class="warn">This page is not in the map yet.</span><br>Add it in the side panel, then pick components.';
    }
    const named = this.resolved.size;
    const suggested = this.suggestions.length;
    const flash = this.flashHtml();
    const keys = suggested
      ? 'Tab: review suggestions &middot; Enter: accept &middot; Backspace: reject'
      : 'Click an outline to name it';
    return (
      `<b>Adding to ${escapeHtml(this.sync.page.name)}</b><br>` +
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

  private pick(path: EventTarget[]): Pick | null {
    for (const node of path) {
      if (!(node instanceof Element)) continue;
      if (this.overlay.isOwn(node)) return null;
      const id = this.resolvedIds.get(node);
      if (id) return { kind: 'selected', id, el: node };
      const suggestion = this.suggestionByEl.get(node);
      if (suggestion) return { kind: 'suggestion', suggestion, el: node };
      if (this.candidateEls.has(node)) return { kind: 'candidate', el: node };
    }
    if (this.sync?.settings.inspectAny) {
      const first = path.find((n): n is Element => n instanceof Element);
      if (first && !this.overlay.isOwn(first) && !['HTML', 'BODY'].includes(first.tagName)) {
        return { kind: 'any', el: first };
      }
    }
    return null;
  }

  private onMove(event: MouseEvent) {
    if (!this.active || this.target) return;
    if (this.parts.active) return this.parts.move(event.composedPath());
    const picked = this.pick(event.composedPath());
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
      this.flash(
        this.sync?.settings.inspectAny
          ? 'Nothing selectable there.'
          : 'No outline there. Turn on "Inspect any element" in the panel to pick anything.',
      );
      return;
    }
    if (!this.sync?.page) {
      this.flash('Add this page to the map first.');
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

  private ancestorChain(el: Element): Element[] {
    const chain = [el];
    let last = boxOf(el);
    for (let cur = composedParent(el); cur && chain.length < MAX_CHAIN; cur = composedParent(cur)) {
      if (['HTML', 'BODY'].includes(cur.tagName)) break;
      if (!isVisible(cur) || isTooBigForTarget(cur)) break;
      const box = boxOf(cur);
      const sameBox =
        Math.abs(box.width - last.width) < 2 &&
        Math.abs(box.height - last.height) < 2 &&
        !this.candidateEls.has(cur);
      if (sameBox) continue;
      chain.push(cur);
      last = box;
    }
    return chain;
  }

  private openNew(el: Element, preset?: { name: string; variant?: string }) {
    this.target = { chain: this.ancestorChain(el), index: 0 };
    const guess = preset ?? this.suggestionByEl.get(el);
    this.showPopover(guess?.name ?? '', guess?.variant ?? '');
  }

  private openEdit(id: string, el: Element) {
    this.target = { chain: [el], index: 0, editId: id };
    const view = this.sync?.components.find((c) => c.id === id);
    this.showPopover(view?.name ?? '', view?.variant ?? '');
  }

  private showPopover(name: string, variant = '') {
    const target = this.target!;
    const el = target.chain[target.index];
    const box = boxOf(el);
    const editing = target.editId !== undefined;

    this.overlay.popover.open({
      mode: editing ? 'edit' : 'new',
      anchor: { x: box.left, y: box.top, w: box.width, h: box.height },
      name,
      names: this.sync?.names ?? [],
      variant,
      variants: this.sync?.variants ?? {},
      partType: 'text',
      crumbs: target.chain.map(crumbLabel),
      activeCrumb: target.index,
      similarCount: editing ? 0 : this.findSimilar(el).length,
      onCrumb: (index) => {
        target.index = index;
        const chosen = target.chain[index];
        const chosenBox = boxOf(chosen);
        this.overlay.popover.update({
          anchor: { x: chosenBox.left, y: chosenBox.top, w: chosenBox.width, h: chosenBox.height },
          activeCrumb: index,
          similarCount: this.findSimilar(chosen).length,
        });
        this.schedule();
      },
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
  private async submit({ name, similar, variant }: PopoverResult, thenParts: boolean) {
    const target = this.target;
    if (!target) return;
    if (target.editId) {
      const reply = await this.send({
        type: 'component:update',
        id: target.editId,
        name,
        variant,
      });
      const el = target.chain[target.index];
      this.closePopover();
      this.applyReply(reply);
      this.flash(reply?.error ?? `Saved "${name}"`);
      if (thenParts && !reply?.error) this.parts.start(target.editId, el);
      return;
    }
    const el = target.chain[target.index];
    const elements = [el, ...(similar ? this.findSimilar(el) : [])];
    this.closePopover();
    const reply = await this.save(
      elements.map((e) => this.draftFor(e, name, variant)),
      'manual',
      elements.length === 1 ? `Saved "${name}"` : `Saved "${name}" on ${elements.length} elements`,
    );

    // "Next" walks through the parts of the new component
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

  private draftFor(el: Element, name: string, variant = ''): ComponentDraft {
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
