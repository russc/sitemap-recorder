import { hash } from '../shared/hash';
import { CLICK_ATTR } from '../shared/hooks';
import { normalizeLabel } from '../shared/normalize';
import { ElementInput, Rect, SHADOW_SEP, Selector } from '../shared/types';

export const HEATMAP_HOST_ID = '__sitemap_recorder_heatmap__';

export const INTERACTIVE = [
  'a[href]',
  'area[href]',
  'button',
  'summary',
  '[role="button"]',
  '[role="link"]',
  '[role="menuitem"]',
  '[role="tab"]',
  '[role="option"]',
  'input[type="button"]',
  'input[type="submit"]',
  'input[type="reset"]',
  'input[type="image"]',
  // Angular: routerLink (the attribute name is case-insensitive in HTML), AngularJS, dev-mode reflections
  '[routerlink]',
  '[router-link]',
  '[ng-reflect-router-link]',
  '[ng-click]',
  '[data-ng-click]',
  // Ionic 3/4 style "tappable" things, plain inline handlers
  '[tappable]',
  '[onclick]',
  'ion-button',
  'ion-fab-button',
  'ion-tab-button',
  'ion-back-button',
  'ion-menu-button',
  'ion-segment-button',
  'ion-item[button]',
  'ion-item[href]',
  'ion-item-option',
  'ion-card[button]',
  'ion-card[href]',
  'ion-chip',
  'ion-breadcrumb',
  'ion-router-link',
  'ion-nav-link',
  'ion-anchor',
].join(',');

const DISABLED = '[disabled],[aria-disabled="true"],.button-disabled,.item-disabled,.ion-disabled';

const isCustomElement = (el: Element) => el.localName.includes('-');

/** Elements bigger than this share of the viewport are layout containers, not click targets. */
const MAX_TARGET_VIEWPORT_SHARE = 0.8;

export function isTooBigForTarget(el: Element): boolean {
  const r = boxOf(el);
  return r.width * r.height > window.innerWidth * window.innerHeight * MAX_TARGET_VIEWPORT_SHARE;
}

/**
 * Web components that are interactive without any of the usual attributes:
 * - `<my-link href="/x">`
 * - `<my-tab tabindex="0">` (made focusable on purpose)
 * - components that attach a shadow root with `delegatesFocus` (they wrap a button or input)
 * - anything the page attached a click listener to (marked with CLICK_ATTR by main-world-hooks.ts;
 *   this is how Angular's `(click)` and most web components make arbitrary elements clickable)
 */
function isInteractiveByConvention(el: Element): boolean {
  if (el.hasAttribute(CLICK_ATTR)) return !isTooBigForTarget(el);
  if (!isCustomElement(el)) return false;
  const tabindex = el.getAttribute('tabindex');
  const focusable = tabindex !== null && Number(tabindex) >= 0;
  const hasHref = !!el.getAttribute('href');
  const delegatesFocus = !!el.shadowRoot?.delegatesFocus;
  return (focusable || hasHref || delegatesFocus) && !isTooBigForTarget(el);
}
export const SKIP_TAGS = new Set([
  'SCRIPT',
  'STYLE',
  'NOSCRIPT',
  'TEMPLATE',
  'HEAD',
  'LINK',
  'META',
  'TITLE',
]);

export function matchesInteractive(el: Element): boolean {
  try {
    if (el.matches(DISABLED)) return false;
    return el.matches(INTERACTIVE) || isInteractiveByConvention(el);
  } catch {
    return false;
  }
}

/** Parent in the composed tree (crosses shadow boundaries). */
export function composedParent(node: Node): Element | null {
  const p = node.parentNode;
  if (!p) return null;
  if (p instanceof ShadowRoot) return p.host;
  return p instanceof Element ? p : null;
}

export function composedContains(ancestor: Element, node: Node | null): boolean {
  for (
    let cur: Node | null = node;
    cur;
    cur = cur instanceof Element ? composedParent(cur) : (cur as ChildNode).parentNode
  ) {
    if (cur === ancestor) return true;
  }
  return false;
}

const isDisplayContents = (el: Element) => getComputedStyle(el).display === 'contents';

/** What an element renders as a child: slotted nodes for a <slot>, shadow children for a host, else its children. */
function renderedChildren(el: Element): Element[] {
  if (el instanceof HTMLSlotElement) {
    const assigned = el.assignedElements({ flatten: true });
    return assigned.length ? assigned : [...el.children];
  }
  return [...(el.shadowRoot ?? el).children];
}

/**
 * Bounding box of an element. Web components are often `display: contents`
 * (no box of their own); for those the box is the union of what they render.
 */
export function boxOf(el: Element, depth = 0): DOMRect {
  const own = el.getBoundingClientRect();
  if (own.width || own.height || depth > 4 || !isDisplayContents(el)) return own;

  let left = Infinity;
  let top = Infinity;
  let right = -Infinity;
  let bottom = -Infinity;
  for (const child of renderedChildren(el)) {
    const r = boxOf(child, depth + 1);
    if (!r.width && !r.height) continue;
    left = Math.min(left, r.left);
    top = Math.min(top, r.top);
    right = Math.max(right, r.right);
    bottom = Math.max(bottom, r.bottom);
  }
  if (left === Infinity) return own;
  return new DOMRect(left, top, right - left, bottom - top);
}

export function isVisible(el: Element): boolean {
  const withCheck = el as Element & { checkVisibility?: (options?: object) => boolean };
  // checkVisibility() is always false for display:contents (no box), so only use it for real boxes
  if (
    withCheck.checkVisibility &&
    !isDisplayContents(el) &&
    !withCheck.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })
  ) {
    return false;
  }
  const r = boxOf(el);
  return r.width >= 2 && r.height >= 2;
}

export function rectOf(el: Element): Rect {
  const r = boxOf(el);
  return {
    x: Math.round(r.x),
    y: Math.round(r.y),
    w: Math.round(r.width),
    h: Math.round(r.height),
  };
}

// ------------------------------------------------------------------ labels

export function deepText(node: Node, limit = 200): string {
  const parts: string[] = [];
  let len = 0;
  const walk = (n: Node) => {
    if (len >= limit) return;
    if (n.nodeType === Node.TEXT_NODE) {
      const t = (n.textContent ?? '').replace(/\s+/g, ' ').trim();
      if (t) {
        parts.push(t);
        len += t.length + 1;
      }
      return;
    }
    if (!(n instanceof Element)) return;
    if (SKIP_TAGS.has(n.tagName) || n.localName === 'svg') return;
    if (n.shadowRoot) {
      n.shadowRoot.childNodes.forEach(walk);
    } else if (n instanceof HTMLSlotElement) {
      const assigned = n.assignedNodes({ flatten: true });
      (assigned.length ? assigned : [...n.childNodes]).forEach(walk);
    } else {
      n.childNodes.forEach(walk);
    }
  };
  walk(node);
  return parts.join(' ').slice(0, limit);
}

function findDeep(el: Element, sel: string): Element | null {
  const direct = el.querySelector(sel);
  if (direct) return direct;
  if (el.shadowRoot) {
    const f = el.shadowRoot.querySelector(sel);
    if (f) return f;
  }
  for (const c of el.querySelectorAll('*')) {
    if (c.shadowRoot) {
      const f = c.shadowRoot.querySelector(sel);
      if (f) return f;
    }
  }
  return null;
}

export function elementLabel(el: Element): string {
  const attr = (n: string) => (el.getAttribute(n) ?? '').trim();
  let label = attr('aria-label') || attr('title');
  if (!label) label = deepText(el, 120);
  if (!label) {
    const lab = el.getAttribute('aria-labelledby');
    if (lab) {
      const ref = (el.getRootNode() as Document | ShadowRoot).getElementById?.(lab.split(/\s+/)[0]);
      if (ref) label = deepText(ref, 120);
    }
  }
  if (!label) {
    const icon = findDeep(el, 'ion-icon');
    const name = icon?.getAttribute('name') ?? icon?.getAttribute('src');
    if (name) label = `icon:${name.split('/').pop()}`;
  }
  if (!label) {
    const img = findDeep(el, 'img[alt]');
    label = img?.getAttribute('alt') ?? '';
  }
  // web components often take their caption as an attribute: <my-button label="Save">
  if (!label && isCustomElement(el)) label = attr('label') || attr('text') || attr('header');
  if (!label) label = attr('value') || attr('alt') || attr('name') || attr('data-testid');
  if (!label) {
    const h = hrefOf(el);
    if (h) {
      try {
        label = new URL(h).pathname.split('/').filter(Boolean).pop() ?? '';
      } catch {
        /* ignore */
      }
    }
  }
  return label.replace(/\s+/g, ' ').trim().slice(0, 120);
}

// ------------------------------------------------------------------ hrefs

export function hrefOf(el: Element): string | undefined {
  let raw =
    el.getAttribute('href') ||
    el.getAttribute('routerlink') ||
    el.getAttribute('router-link') ||
    el.getAttribute('ng-reflect-router-link') ||
    el.getAttribute('ng-reflect-href') ||
    el.getAttribute('data-href');
  if (!raw && el.localName === 'ion-back-button') raw = el.getAttribute('default-href');
  if (!raw) return undefined;
  raw = raw.trim();
  if (!raw || /^(javascript:|mailto:|tel:|sms:|data:)/i.test(raw)) return undefined;
  if (!el.getAttribute('href') && raw.includes(',') && !/\s/.test(raw))
    raw = raw.replace(/,+/g, '/').replace(/\/{2,}/g, '/');
  try {
    return new URL(raw, location.href).href;
  } catch {
    return undefined;
  }
}

function hrefForFp(h?: string): string {
  if (!h) return '';
  try {
    const u = new URL(h);
    const hr = /^#!?\//.test(u.hash) ? u.hash : '';
    return u.origin + u.pathname + hr;
  } catch {
    return h;
  }
}

// ------------------------------------------------------------------ selectors

const VOLATILE_ID = /\d{3,}|[0-9a-f]{8,}|ion-overlay|^ng-|:r\d|^\d|^__|-\d+$/i;
export function isStableId(id: string): boolean {
  return !!id && !VOLATILE_ID.test(id);
}

function segment(el: Element): { seg: string; anchor: boolean } {
  if (isStableId(el.id)) {
    const root = el.getRootNode() as Document | ShadowRoot;
    try {
      if (root.querySelectorAll('#' + CSS.escape(el.id)).length === 1)
        return { seg: '#' + CSS.escape(el.id), anchor: true };
    } catch {
      /* fall through */
    }
  }
  const tag = el.localName;
  let n = 1;
  let same = 0;
  for (let s = el.previousElementSibling; s; s = s.previousElementSibling)
    if (s.localName === tag) n++;
  for (let s = el.nextElementSibling; s; s = s.nextElementSibling) if (s.localName === tag) same++;
  return { seg: same || n > 1 ? `${tag}:nth-of-type(${n})` : tag, anchor: false };
}

/** Shadow-piercing css path; shadow boundaries are joined with SHADOW_SEP. */
export function cssPath(el: Element): string {
  const groups: string[] = [];
  let group: string[] = [];
  let cur: Element | null = el;
  while (cur) {
    const { seg, anchor } = segment(cur);
    group.unshift(seg);
    const parent: ParentNode | null = cur.parentNode;
    if (!parent || parent.nodeType === Node.DOCUMENT_NODE) break;
    if (parent instanceof ShadowRoot) {
      groups.unshift(group.join(' > '));
      group = [];
      cur = parent.host;
      continue;
    }
    if (anchor) {
      // inside light DOM an id anchors the whole path; inside a shadow root keep climbing to the host
      const root = cur.getRootNode();
      if (!(root instanceof ShadowRoot)) break;
      groups.unshift(group.join(' > '));
      group = [];
      cur = root.host;
      continue;
    }
    cur = parent as Element;
  }
  if (group.length) groups.unshift(group.join(' > '));
  return groups.join(SHADOW_SEP);
}

const TESTID_ATTRS = ['data-testid', 'data-test', 'data-cy', 'data-qa', 'data-test-id'];

export function buildSelectors(el: Element, label: string): Selector[] {
  const out: Selector[] = [];
  const tag = el.localName;
  for (const a of TESTID_ATTRS) {
    const v = el.getAttribute(a);
    if (v) {
      out.push({ type: 'testid', value: `[${a}="${v.replace(/"/g, '\\"')}"]` });
      break;
    }
  }
  if (isStableId(el.id)) out.push({ type: 'id', value: '#' + CSS.escape(el.id) });
  for (const a of ['href', 'routerlink', 'router-link']) {
    const v = el.getAttribute(a);
    if (v && !/^javascript:/i.test(v)) {
      out.push({ type: 'href', value: `${tag}[${a}="${v.replace(/"/g, '\\"')}"]` });
      break;
    }
  }
  if (label && !label.startsWith('icon:'))
    out.push({ type: 'text', value: `${tag}:has-text("${label.replace(/"/g, '\\"')}")` });
  out.push({ type: 'css', value: cssPath(el) });
  return out;
}

function deepQueryOne(root: Document | ShadowRoot, sel: string): Element | null {
  try {
    const hit = root.querySelector(sel);
    if (hit) return hit;
  } catch {
    return null;
  }
  for (const c of root.querySelectorAll('*')) {
    if (c.shadowRoot) {
      const f = deepQueryOne(c.shadowRoot, sel);
      if (f) return f;
    }
  }
  return null;
}

/** Resolve a (possibly shadow-piercing) css selector produced by cssPath/buildSelectors. */
export function queryDeep(sel: string): Element | null {
  if (!sel.includes(SHADOW_SEP)) return deepQueryOne(document, sel);
  let root: Document | ShadowRoot | Element = document;
  const parts = sel.split(SHADOW_SEP);
  let el: Element | null = null;
  for (let i = 0; i < parts.length; i++) {
    el = root.querySelector(parts[i]);
    if (!el) return null;
    if (i < parts.length - 1) {
      if (!el.shadowRoot) return null;
      root = el.shadowRoot;
    }
  }
  return el;
}

export function querySelectors(selectors: Selector[]): Element | null {
  for (const s of selectors) {
    if (s.type === 'text') continue;
    const el = queryDeep(s.value);
    if (el) return el;
  }
  return null;
}

// ------------------------------------------------------------------ descriptors

export function describe(el: Element): ElementInput {
  const label = elementLabel(el);
  const href = hrefOf(el);
  const tag = el.localName;
  const role = el.getAttribute('role') ?? undefined;
  const norm = normalizeLabel(label);
  const key = [tag, role ?? '', norm, hrefForFp(href), norm || href ? '' : cssPath(el)].join('|');
  return {
    fp: 'e' + hash(key),
    tag,
    ionType: tag.startsWith('ion-') ? tag : undefined,
    role,
    label,
    href,
    selectors: buildSelectors(el, label),
    rect: rectOf(el),
  };
}

export function cursorIsPointer(el: Element): boolean {
  return getComputedStyle(el).cursor === 'pointer';
}

/** If `el` is an internal part of an interactive component (e.g. `button.button-native` inside `ion-button`), return the host. */
export function liftToHost(el: Element): Element {
  let cur = el;
  for (;;) {
    const root = cur.getRootNode();
    if (root instanceof ShadowRoot && matchesInteractive(root.host)) cur = root.host;
    else break;
  }
  return cur;
}

export function closestInteractive(path: EventTarget[]): Element | null {
  const els = path.filter((n): n is Element => n instanceof Element);
  for (const el of els) {
    if (el.id === HEATMAP_HOST_ID) return null;
    if (matchesInteractive(el)) return liftToHost(el);
  }
  // click-handler driven UIs: outermost contiguous cursor:pointer region
  let region: Element | null = null;
  for (const el of els) {
    if (['HTML', 'BODY'].includes(el.tagName)) break;
    if (cursorIsPointer(el)) region = el;
    else if (region) break;
  }
  return region ? liftToHost(region) : null;
}
