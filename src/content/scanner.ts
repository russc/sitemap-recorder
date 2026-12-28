import { hash } from '../shared/hash';
import { FLUSH_EVENT } from '../shared/hooks';
import type {
  ElementInput,
  Interrupt,
  InterruptHit,
  InterruptType,
  OverlayInfo,
} from '../shared/types';
import {
  HEATMAP_HOST_ID,
  SKIP_TAGS,
  boxOf,
  buildSelectors,
  composedContains,
  deepText,
  describe,
  isStableId,
  isTooBigForTarget,
  isVisible,
  matchesInteractive,
  querySelectors,
} from './dom';

export interface ScannedElement {
  input: ElementInput;
  el: Element;
}

export interface ScanResult {
  elements: ScannedElement[];
  overlay: { info: OverlayInfo; el: Element } | null;
  hasPassword: boolean;
  interrupts: { hit: InterruptHit; el: Element }[];
  shadowRoots: ShadowRoot[];
}

const OVERLAY_SELECTOR =
  'ion-modal,ion-popover,ion-action-sheet,ion-alert,ion-menu,[role="dialog"],[role="alertdialog"],[aria-modal="true"],dialog[open]';
const MAX_ELEMENTS = 25000;

const CONSENT_RE =
  /cookie|consent|gdpr|ccpa|privacy (settings|preferences|policy|notice)|your privacy|tracking technolog/i;
const CONSENT_BTN_RE =
  /accept|agree|allow|reject|decline|deny|manage|preferences|got it|\bok\b|okay|customi[sz]e|only necessary|essential/i;

function walk(
  node: ParentNode,
  parentCursor: string,
  visit: (el: Element, cs: CSSStyleDeclaration, parentCursor: string) => void,
  counter: { n: number },
) {
  for (let el = node.firstElementChild; el; el = el.nextElementSibling) {
    if (counter.n++ > MAX_ELEMENTS) return;
    if (SKIP_TAGS.has(el.tagName) || el.localName === 'svg' || el.id === HEATMAP_HOST_ID) continue;
    const cs = getComputedStyle(el);
    if (cs.display === 'none') continue;
    visit(el, cs, parentCursor);
    walk(el, cs.cursor, visit, counter);
    if (el.shadowRoot) walk(el.shadowRoot, cs.cursor, visit, counter);
  }
}

function collectDeep(root: Element, pred: (el: Element) => boolean, max = 200): Element[] {
  const out: Element[] = [];
  const counter = { n: 0 };
  const visit = (el: Element) => {
    if (out.length < max && pred(el)) out.push(el);
  };
  const rec = (node: ParentNode) => {
    for (let el = node.firstElementChild; el; el = el.nextElementSibling) {
      if (counter.n++ > 4000) return;
      if (SKIP_TAGS.has(el.tagName)) continue;
      visit(el);
      rec(el);
      if (el.shadowRoot) rec(el.shadowRoot);
    }
  };
  visit(root);
  rec(root);
  if (root.shadowRoot) rec(root.shadowRoot);
  return out;
}

function containsPassword(root: Element): boolean {
  return (
    collectDeep(
      root,
      (e) => e.localName === 'input' && (e as HTMLInputElement).type === 'password',
      1,
    ).length > 0
  );
}

function hasDismissy(root: Element): boolean {
  return (
    collectDeep(
      root,
      (e) =>
        matchesInteractive(e) &&
        CONSENT_BTN_RE.test(e.getAttribute('aria-label') ?? deepText(e, 60)),
      1,
    ).length > 0
  );
}

function classify(el: Element, dialogLike: boolean): InterruptType | null {
  const text = deepText(el, 900);
  if (CONSENT_RE.test(text) && hasDismissy(el)) return 'consent';
  if (dialogLike && containsPassword(el)) return 'login';
  return null;
}

function interruptSig(el: Element, type: InterruptType): string {
  const cls = [...el.classList]
    .filter((c) => !/\d/.test(c))
    .slice(0, 3)
    .join('.');
  return `${el.localName}|${isStableId(el.id) ? el.id : ''}|${cls}|${type}`;
}

export function interruptIdFor(el: Element, type: InterruptType): string {
  return `int|${type}|${hash(interruptSig(el, type))}`;
}

function headingOf(el: Element): string {
  const attr =
    el.getAttribute('header') || el.getAttribute('aria-label') || el.getAttribute('data-title');
  if (attr) return attr.trim();
  const h = collectDeep(
    el,
    (e) =>
      ['ion-title', 'h1', 'h2', 'h3', 'ion-card-title', 'legend'].includes(e.localName) ||
      e.getAttribute('role') === 'heading',
    1,
  )[0];
  return h ? deepText(h, 80) : deepText(el, 40);
}

function componentTag(el: Element): string {
  const c = collectDeep(
    el,
    (e) => e.localName.includes('-') && !e.localName.startsWith('ion-') && e !== el,
    1,
  )[0];
  return c?.localName ?? '';
}

function overlayInfo(el: Element): OverlayInfo {
  const title = headingOf(el).replace(/\s+/g, ' ').trim();
  const comp = componentTag(el);
  return {
    tag: el.localName,
    title,
    sig: [el.localName, comp, title.replace(/\d+/g, '#').slice(0, 50)].filter(Boolean).join('|'),
  };
}

function overlayOpen(el: Element): boolean {
  if (el.classList.contains('overlay-hidden')) return false;
  if (el.localName === 'ion-menu')
    return el.classList.contains('show-menu') && !el.classList.contains('menu-pane-visible');
  return true;
}

export function scan(known: Interrupt[]): ScanResult {
  // ask the main-world hooks to mark elements that have click listeners (see shared/hooks.ts)
  document.dispatchEvent(new CustomEvent(FLUSH_EVENT));

  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const counter = { n: 0 };
  const interactive: Element[] = [];
  const overlays: Element[] = [];
  const fixed: Element[] = [];
  const passwords: Element[] = [];
  const shadowRoots: ShadowRoot[] = [];

  walk(
    document,
    '',
    (el, cs, pc) => {
      if (el.shadowRoot) shadowRoots.push(el.shadowRoot);
      if (cs.position === 'fixed' || cs.position === 'sticky') fixed.push(el);
      if (el.matches(OVERLAY_SELECTOR)) overlays.push(el);
      if (el.localName === 'input' && (el as HTMLInputElement).type === 'password')
        passwords.push(el);

      const inShadow = el.getRootNode() instanceof ShadowRoot;
      if (matchesInteractive(el)) {
        // skip internals of interactive web components (host is the real target)
        if (inShadow) {
          let root = el.getRootNode();
          while (root instanceof ShadowRoot) {
            if (matchesInteractive(root.host)) return;
            root = root.host.getRootNode();
          }
        }
        interactive.push(el);
      } else if (
        cs.cursor === 'pointer' &&
        pc !== 'pointer' &&
        !['html', 'body'].includes(el.localName)
      ) {
        if (!isTooBigForTarget(el)) interactive.push(el);
      }
    },
    counter,
  );

  // ---- interrupts: user/known first, then heuristics
  const interrupts: { hit: InterruptHit; el: Element }[] = [];
  const seenIds = new Set<string>();
  const addInterrupt = (el: Element, hit: InterruptHit) => {
    if (seenIds.has(hit.id)) return;
    if (interrupts.some((i) => composedContains(i.el, el) || composedContains(el, i.el))) return;
    seenIds.add(hit.id);
    interrupts.push({ hit, el });
  };
  for (const k of known) {
    const el = querySelectors(k.root);
    if (el && isVisible(el))
      addInterrupt(el, { id: k.id, type: k.type, label: k.label, source: k.source, root: k.root });
  }
  const dialogLike = new Set(overlays);
  const bannerCandidates = [...new Set([...fixed, ...overlays])].filter((el) => {
    const r = boxOf(el);
    if (!dialogLike.has(el) && r.width * r.height > vw * vh * 0.6) return false;
    return r.width >= 200 && r.height >= 36 && isVisible(el) && overlayOpen(el);
  });
  for (const el of bannerCandidates) {
    const type = classify(el, dialogLike.has(el) || el.getAttribute('role') === 'dialog');
    if (!type) continue;
    const id = interruptIdFor(el, type);
    const heading = headingOf(el);
    addInterrupt(el, {
      id,
      type,
      label: `${type}: ${heading || el.localName}`.slice(0, 80),
      source: 'auto',
      root: buildSelectors(el, ''),
    });
  }
  const insideInterrupt = (el: Element) => interrupts.some((i) => composedContains(i.el, el));

  // ---- overlay (topmost open, non-interrupt), prefer the outermost wrapper of the topmost one
  const openOverlays = overlays.filter(
    (el) => overlayOpen(el) && isVisible(el) && !insideInterrupt(el),
  );
  let overlay: ScanResult['overlay'] = null;
  if (openOverlays.length) {
    const top = openOverlays[openOverlays.length - 1];
    let outer = top;
    for (const c of openOverlays) if (c !== top && composedContains(c, top)) outer = c;
    overlay = { info: overlayInfo(outer), el: outer };
  }

  const scoped = interactive.filter((el) => {
    if (insideInterrupt(el)) return false;
    if (overlay && !composedContains(overlay.el, el)) return false;
    if (!isVisible(el)) return false;
    return true;
  });
  const elements: ScannedElement[] = scoped.map((el) => ({ el, input: describe(el) }));

  const hasPassword = passwords.some(
    (p) => isVisible(p) && !insideInterrupt(p) && (!overlay || composedContains(overlay.el, p)),
  );
  return { elements, overlay, hasPassword, interrupts, shadowRoots };
}
