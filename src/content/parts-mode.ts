/**
 * "Label parts" mode: after a single component is named, click the elements
 * inside it and name each one as a property (image, icon, text...).
 *
 * Driven by SelectMode, which forwards pointer, key and draw calls while this
 * mode is active.
 */
import type { ComponentView, ContentMsg, ContentReply, ContentSync } from '../shared/messages';
import { ComponentProperty, nameKey } from '../shared/types';
import { boxOf, composedContains } from './dom';
import { Box, Overlay } from './overlay';
import { findParts, propertyTypeFor, relativePath, resolveRelative } from './parts';
import { textOfElement } from './features';

export type Send = (msg: ContentMsg) => Promise<ContentReply | undefined>;

/** What PartsMode needs from the select mode that owns it. */
export interface PartsHost {
  overlay: Overlay;
  send: Send;
  sync(): ContentSync | null;
  applyReply(reply?: ContentReply): void;
  flash(text: string): void;
  redraw(): void;
  /** the components found on the page, by id */
  resolved(): Map<string, Element>;
}

/** A look-alike component that could get the same labels. */
interface Target {
  id: string;
  el: Element;
}

interface Session {
  componentId: string;
  root: Element;
  candidates: Element[];
  /** components created together with this one (the "similar elements" option) */
  siblings: Target[];
  /** set at the end when there are look-alikes to offer the labels to */
  offer: Target[] | null;
  /** the part whose popover is open */
  editing: { el: Element; path: number[] } | null;
}

export class PartsMode {
  private session: Session | null = null;
  private hovered: Element | null = null;
  /** started from the panel before the page had resolved the component */
  private pendingId: string | null = null;

  constructor(private host: PartsHost) {}

  get active(): boolean {
    return this.session !== null;
  }

  // ---------------------------------------------------------------- lifecycle

  start(componentId: string, root: Element, siblings: Target[] = []) {
    this.pendingId = null;
    this.hovered = null;
    this.session = {
      componentId,
      root,
      candidates: findParts(root),
      siblings,
      offer: null,
      editing: null,
    };
    this.host.flash('Click an element inside the component to label it.');
    this.host.redraw();
  }

  /** Start for an existing component; waits until the page has found it. */
  startFor(componentId: string) {
    this.pendingId = componentId;
    this.tryPending();
  }

  /** Called after every scan. */
  refresh() {
    this.tryPending();
    const session = this.session;
    if (!session) return;
    if (!session.root.isConnected) return this.exit();
    session.candidates = findParts(session.root);
  }

  private tryPending() {
    const id = this.pendingId;
    const root = id ? this.host.resolved().get(id) : undefined;
    if (id && root) this.start(id, root);
  }

  exit() {
    this.session = null;
    this.pendingId = null;
    this.hovered = null;
    this.host.overlay.popover.close();
    this.host.redraw();
  }

  // ---------------------------------------------------------------- what is labelled so far

  private view(): ComponentView | undefined {
    const id = this.session?.componentId;
    return this.host.sync()?.components.find((c) => c.id === id);
  }

  private properties(): ComponentProperty[] {
    return this.view()?.properties ?? [];
  }

  /** Labelled parts with their elements, as found right now. */
  private labelled(): { property: ComponentProperty; el: Element }[] {
    const root = this.session?.root;
    if (!root) return [];
    return this.properties().flatMap((property) => {
      const el = resolveRelative(root, property.path);
      return el ? [{ property, el }] : [];
    });
  }

  // ---------------------------------------------------------------- pointer

  /** The part under the pointer: a candidate, a labelled part, or (inspect any) anything inside. */
  private pick(path: EventTarget[]): Element | null {
    const session = this.session;
    if (!session) return null;
    const labelled = new Set(this.labelled().map((l) => l.el));
    const candidates = new Set(session.candidates);
    const elements = path.filter((n): n is Element => n instanceof Element);
    if (elements.some((el) => this.host.overlay.isOwn(el))) return null;

    for (const el of elements) {
      if (el === session.root) break;
      if (!composedContains(session.root, el)) continue;
      if (labelled.has(el) || candidates.has(el)) return el;
    }
    if (this.host.sync()?.settings.inspectAny) {
      return (
        elements.find((el) => el !== session.root && composedContains(session.root, el)) ?? null
      );
    }
    return null;
  }

  move(path: EventTarget[]) {
    if (!this.session || this.session.editing || this.session.offer) return;
    const el = this.pick(path);
    if (el !== this.hovered) {
      this.hovered = el;
      this.host.redraw();
    }
  }

  click(path: EventTarget[]) {
    const session = this.session;
    if (!session) return;
    if (session.offer) {
      this.host.flash('Press Enter to apply the labels, or Esc to skip.');
      return;
    }
    const el = this.pick(path);
    if (!el) {
      this.host.flash('Click an element inside the component. Enter when you are done.');
      return;
    }
    this.openPart(el);
  }

  // ---------------------------------------------------------------- naming a part

  private openPart(el: Element) {
    const session = this.session!;
    const path = relativePath(session.root, el);
    if (!path) return;
    const sync = this.host.sync();
    const existing = this.properties().find(
      (p) => p.path.length === path.length && p.path.every((n, i) => n === path[i]),
    );
    session.editing = { el, path };
    this.hovered = null;

    const box = boxOf(el);
    this.host.overlay.popover.open({
      mode: existing ? 'part-edit' : 'part',
      anchor: { x: box.left, y: box.top, w: box.width, h: box.height },
      name: existing?.name ?? '',
      names: sync?.propertyNames ?? [],
      variant: '',
      variants: {},
      container: false,
      partType: existing?.type ?? propertyTypeFor(el),
      crumbs: [],
      activeCrumb: 0,
      similarCount: 0,
      onCrumb: () => undefined,
      onSimilarHover: () => undefined,
      onSave: ({ name, type }) => void this.saveProperty(el, path, name, type),
      onDelete: existing ? () => void this.deleteProperty(existing.id) : undefined,
      onCancel: () => this.closePart(),
    });
    this.host.redraw();
  }

  private closePart() {
    this.host.overlay.popover.close();
    if (this.session) this.session.editing = null;
    this.host.redraw();
  }

  private async saveProperty(
    el: Element,
    path: number[],
    name: string,
    type: ComponentProperty['type'],
  ) {
    const session = this.session;
    if (!session) return;
    const reply = await this.host.send({
      type: 'property:add',
      componentId: session.componentId,
      property: { name, type, path, tag: el.localName, text: textOfElement(el) || undefined },
    });
    if (reply?.error) {
      this.host.flash(reply.error); // keep the popover open so the name can be fixed
      return;
    }
    this.closePart();
    this.host.applyReply(reply);
    this.host.flash(`Labelled "${name}"`);
  }

  private async deleteProperty(propertyId: string) {
    const session = this.session;
    if (!session) return;
    const reply = await this.host.send({
      type: 'property:delete',
      componentId: session.componentId,
      propertyId,
    });
    this.closePart();
    this.host.applyReply(reply);
    this.host.flash('Label removed');
  }

  // ---------------------------------------------------------------- finishing

  /** Enter or Esc while no popover is open. */
  key(event: KeyboardEvent): boolean {
    const session = this.session;
    if (!session || session.editing) return false;
    if (event.key !== 'Enter' && event.key !== 'Escape') return false;

    if (session.offer) {
      if (event.key === 'Enter') void this.applyToSimilar(session);
      else this.exit();
    } else {
      this.finish();
    }
    return true;
  }

  private finish() {
    const session = this.session!;
    const targets = this.similarTargets();
    if (this.properties().length && targets.length) {
      session.offer = targets;
      this.host.redraw();
      return;
    }
    this.exit();
  }

  /**
   * Look-alikes that could get the same labels: same name and variant, no
   * properties yet, and every labelled part exists in their markup.
   */
  private similarTargets(): Target[] {
    const session = this.session!;
    const view = this.view();
    if (!view) return [];
    const found = new Map<string, Element>();
    for (const t of session.siblings) found.set(t.id, t.el);
    for (const [id, el] of this.host.resolved()) found.set(id, el);

    const properties = this.properties();
    const sync = this.host.sync();
    const targets: Target[] = [];
    for (const [id, el] of found) {
      if (id === view.id) continue;
      const other = sync?.components.find((c) => c.id === id);
      if (!other || other.container || other.properties?.length) continue;
      if (nameKey(other.name) !== nameKey(view.name)) continue;
      if ((other.variant ?? '') !== (view.variant ?? '')) continue;
      const fits = properties.every((p) => resolveRelative(el, p.path)?.localName === p.tag);
      if (fits) targets.push({ id, el });
    }
    return targets;
  }

  private async applyToSimilar(session: Session) {
    const reply = await this.host.send({
      type: 'property:apply',
      fromId: session.componentId,
      toIds: (session.offer ?? []).map((t) => t.id),
    });
    this.host.applyReply(reply);
    this.host.flash(reply?.error ?? `Applied to ${reply?.ids?.length ?? 0} components`);
    this.exit();
  }

  // ---------------------------------------------------------------- drawing

  boxes(): Box[] {
    const session = this.session;
    if (!session) return [];
    const boxes: Box[] = [];
    const add = (el: Element, kind: Box['kind'], label?: string) => {
      const r = boxOf(el);
      if (r.width < 2 || r.height < 2) return;
      if (r.bottom < 0 || r.right < 0 || r.top > window.innerHeight || r.left > window.innerWidth)
        return;
      boxes.push({ x: r.left, y: r.top, w: r.width, h: r.height, kind, label });
    };

    const labelled = this.labelled();
    const labelledEls = new Set(labelled.map((l) => l.el));
    add(session.root, 'selected', this.view()?.name);
    for (const el of session.candidates) {
      if (!labelledEls.has(el) && el !== this.hovered) add(el, 'part');
    }
    for (const { property, el } of labelled)
      add(el, 'labeled', `${property.name} (${property.type})`);
    if (session.editing) add(session.editing.el, 'hover', 'Selected');
    else if (this.hovered) add(this.hovered, 'hover', propertyTypeFor(this.hovered));
    for (const target of session.offer ?? []) add(target.el, 'similar');
    return boxes;
  }

  hud(): string {
    const session = this.session;
    const view = this.view();
    if (!session || !view) return '';
    const title = view.variant ? `${view.name} (${view.variant})` : view.name;
    const escape = (text: string) =>
      text.replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[c]!);

    if (session.offer) {
      const count = this.properties().length;
      return (
        `<b>Apply ${count} label${count === 1 ? '' : 's'} to ${session.offer.length} similar component${session.offer.length === 1 ? '' : 's'}?</b><br>` +
        '<span class="muted">Enter: apply &middot; Esc: no</span>'
      );
    }
    return (
      `<b>Labeling parts of ${escape(title)}</b><br>` +
      `${this.properties().length} labelled<br>` +
      '<span class="muted">Click an element inside it &middot; Enter or Esc when done</span>'
    );
  }
}
