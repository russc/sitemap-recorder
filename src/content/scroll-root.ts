/**
 * Ionic / Angular apps often lock the document and scroll inside `ion-content`
 * (or another overflow container). Export uses window scroll unless we find one of those.
 */
import { boxOf } from './dom';

type IonContentHost = HTMLElement & {
  getScrollElement?: () => Promise<HTMLElement>;
  scrollToPoint?: (x: number, y: number, duration: number) => Promise<void>;
  scrollToTop?: (duration: number) => Promise<void>;
  scrollToBottom?: (duration: number) => Promise<void>;
};

const scrollableStyle = (el: HTMLElement) => {
  const s = getComputedStyle(el);
  const oy = s.overflowY;
  return oy === 'auto' || oy === 'scroll' || oy === 'overlay';
};

const visibleArea = (el: Element) => {
  const r = el.getBoundingClientRect();
  const w = Math.max(0, Math.min(r.right, window.innerWidth) - Math.max(r.left, 0));
  const h = Math.max(0, Math.min(r.bottom, window.innerHeight) - Math.max(r.top, 0));
  return w * h;
};

/** Light DOM and open shadow roots (ion-router-outlet stacks pages in shadow). */
export function forEachElementDeep(root: ParentNode, fn: (el: HTMLElement) => void) {
  const walk = (node: ParentNode) => {
    if (node instanceof HTMLElement) {
      fn(node);
      if (node.shadowRoot) walk(node.shadowRoot);
    }
    for (const child of node.children) walk(child);
  };
  walk(root);
}

async function ionScrollElement(ion: Element): Promise<HTMLElement | null> {
  const host = ion as IonContentHost;
  if (typeof host.getScrollElement === 'function') {
    try {
      return await host.getScrollElement();
    } catch {
      /* custom element not ready */
    }
  }
  const root = ion.shadowRoot;
  if (!root) return null;
  return (
    (root.querySelector('.inner-scroll') as HTMLElement | null) ??
    (root.querySelector('main') as HTMLElement | null) ??
    (root.querySelector('[part="scroll"]') as HTMLElement | null)
  );
}

/** Ionic keeps off-screen tab/page copies in the DOM; only capture the visible page. */
function ionContentIsActive(ion: Element): boolean {
  if (visibleArea(ion) < 80) return false;
  const s = getComputedStyle(ion);
  if (s.display === 'none' || s.visibility === 'hidden' || Number(s.opacity) === 0) return false;

  const page = ion.closest('ion-page,.ion-page');
  if (!page || !(page instanceof HTMLElement)) return true;
  if (page.getAttribute('aria-hidden') === 'true') return false;
  if (page.classList.contains('ion-page-hidden')) return false;
  const ps = getComputedStyle(page);
  if (ps.display === 'none' || ps.visibility === 'hidden') return false;
  return visibleArea(page) >= 80;
}

function walkScrollables(fn: (el: HTMLElement) => void) {
  forEachElementDeep(document.documentElement, fn);
}

function largestOverflowScroller(): HTMLElement | null {
  let best: HTMLElement | null = null;
  let bestExtra = 0;
  walkScrollables((el) => {
    if (!scrollableStyle(el)) return;
    const extra = el.scrollHeight - el.clientHeight;
    if (extra <= bestExtra) return;
    bestExtra = extra;
    best = el;
  });
  return best;
}

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

const withTimeout = async <T>(promise: Promise<T>, ms: number, fallback: T): Promise<T> => {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<T>((resolve) => {
        timer = setTimeout(() => resolve(fallback), ms);
      }),
    ]);
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
};

async function measureIonPageHeight(
  host: IonContentHost,
  scrollEl: HTMLElement,
): Promise<number> {
  const fromScrollHeight = scrollEl.scrollHeight;
  if (typeof host.scrollToBottom === 'function') {
    try {
      await withTimeout(host.scrollToBottom(0), 8000, undefined);
      await wait(280);
    } catch {
      /* ignore */
    }
  } else {
    scrollEl.scrollTop = Math.max(0, scrollEl.scrollHeight - scrollEl.clientHeight);
    await wait(200);
  }
  const scrolled = scrollEl.scrollTop;
  const height = Math.max(fromScrollHeight, scrolled + scrollEl.clientHeight);
  if (typeof host.scrollToTop === 'function') {
    await withTimeout(host.scrollToTop(0), 8000, undefined);
  } else scrollEl.scrollTop = 0;
  await wait(120);
  return Math.min(height, 20000);
}

export interface ExportScrollContext {
  /** Element whose `scrollTop` reflects position (inner scroll of ion-content). */
  scrollEl: HTMLElement | null;
  /** `ion-content` host when scrolling through Ionic's API. */
  ionHost: IonContentHost | null;
  pageWidth: number;
  pageHeight: number;
}

const emptyContext = (pageWidth: number, pageHeight: number): ExportScrollContext => ({
  scrollEl: null,
  ionHost: null,
  pageWidth,
  pageHeight,
});

async function bestIonContent(): Promise<{
  host: IonContentHost;
  scrollEl: HTMLElement;
  score: number;
} | null> {
  const hosts: IonContentHost[] = [];
  forEachElementDeep(document.documentElement, (el) => {
    if (el.localName === 'ion-content') hosts.push(el as IonContentHost);
  });

  let best: { host: IonContentHost; scrollEl: HTMLElement; score: number } | null = null;
  for (const host of hosts) {
    if (!ionContentIsActive(host)) continue;
    const scrollEl = await ionScrollElement(host);
    if (!scrollEl) continue;
    const extra = scrollEl.scrollHeight - scrollEl.clientHeight;
    if (extra <= 2) continue;
    const inTabs = host.closest('ion-tabs,.tabs-inner') ? 4000 : 0;
    const score = visibleArea(host) + extra + inTabs;
    if (best && score <= best.score) continue;
    best = { host, scrollEl, score };
  }
  return best;
}

/** Picks window or an inner scroller (visible ion-content first) for full-page capture. */
export async function detectExportScroller(): Promise<ExportScrollContext> {
  const doc = document.documentElement;
  const body = document.body;
  const docH = Math.max(doc.scrollHeight, body?.scrollHeight ?? 0, window.innerHeight);
  const docW = Math.max(doc.scrollWidth, body?.scrollWidth ?? 0, window.innerWidth);
  const docScrolls = docH > window.innerHeight + 2;
  const ionShell = isIonicShell();

  const ion = await bestIonContent();
  const ionHost = ion?.host ?? null;
  const ionScroll = ion?.scrollEl ?? null;

  const overflow = largestOverflowScroller();
  const inner = ionScroll ?? overflow;
  const host = ionHost;

  if (!inner) {
    return emptyContext(docW, docH);
  }

  const innerExtra = inner.scrollHeight - inner.clientHeight;
  const useInner =
    innerExtra > 2 &&
    (!docScrolls ||
      inner.scrollHeight > docH + 40 ||
      (ionShell && !!ionScroll) ||
      (ionScroll && innerExtra > 40));

  if (!useInner) {
    return emptyContext(docW, docH);
  }

  const pageHeight = host
    ? await measureIonPageHeight(host, inner)
    : Math.max(inner.scrollHeight, window.innerHeight);

  const port = scrollClipPort({ scrollEl: inner, ionHost: host, pageWidth: 0, pageHeight });

  return {
    scrollEl: inner,
    ionHost: host,
    pageWidth: Math.max(inner.scrollWidth, inner.clientWidth, port.w),
    pageHeight,
  };
}

function clampViewportRect(r: DOMRectReadOnly) {
  const x = Math.max(0, r.left);
  const y = Math.max(0, r.top);
  const right = Math.min(window.innerWidth, r.right);
  const bottom = Math.min(window.innerHeight, r.bottom);
  const w = Math.max(1, right - x);
  const h = Math.max(1, bottom - y);
  return { x, y, w, h };
}

/** ion-content viewport; when nested in ion-tabs, clamp to `.tabs-inner`. */
function scrollClipPort(ctx: ExportScrollContext) {
  let port = (ctx.ionHost ?? ctx.scrollEl)!.getBoundingClientRect();
  const tabs = ctx.ionHost?.closest('ion-tabs');
  const tabsInner = tabs?.querySelector('.tabs-inner');
  if (tabsInner instanceof HTMLElement) {
    const inner = tabsInner.getBoundingClientRect();
    const left = Math.max(port.left, inner.left);
    const top = Math.max(port.top, inner.top);
    const right = Math.min(port.right, inner.right);
    const bottom = Math.min(port.bottom, inner.bottom);
    if (right > left && bottom > top) {
      port = new DOMRect(left, top, right - left, bottom - top);
    }
  }
  return clampViewportRect(port);
}

/** Visible scrollport in viewport CSS pixels (crop captures here when the document does not scroll). */
export function exportScrollClip(ctx: ExportScrollContext | null) {
  if (!ctx?.scrollEl) return null;
  return scrollClipPort(ctx);
}

export async function scrollExportTo(ctx: ExportScrollContext | null, y: number): Promise<number> {
  const scrollEl = ctx?.scrollEl ?? null;
  const host = ctx?.ionHost ?? null;

  if (host && typeof host.scrollToPoint === 'function') {
    try {
      await host.scrollToPoint(0, y, 0);
      await wait(80);
    } catch {
      if (scrollEl) scrollEl.scrollTop = y;
    }
  } else if (scrollEl) {
    scrollEl.scrollTop = y;
    scrollEl.scrollLeft = 0;
    scrollEl.dispatchEvent(new Event('scroll', { bubbles: true }));
  } else {
    window.scrollTo({ left: 0, top: y, behavior: 'instant' });
    return window.scrollY;
  }

  if (scrollEl) {
    const max = Math.max(0, scrollEl.scrollHeight - scrollEl.clientHeight);
    return Math.min(scrollEl.scrollTop, max);
  }
  return window.scrollY;
}

export function exportScrollTop(ctx: ExportScrollContext | null) {
  if (ctx?.scrollEl) {
    const el = ctx.scrollEl;
    const max = Math.max(0, el.scrollHeight - el.clientHeight);
    return Math.min(el.scrollTop, max);
  }
  return window.scrollY;
}

/** Mark positions in the scroller's content coordinate system (page pixels for stitch). */
/** Viewport union of several elements → page coordinates for export. */
export function exportPageRectUnion(elements: Element[], ctx: ExportScrollContext | null) {
  let left = Infinity;
  let top = Infinity;
  let right = -Infinity;
  let bottom = -Infinity;
  for (const el of elements) {
    const box = boxOf(el);
    if (box.width < 1 || box.height < 1) continue;
    left = Math.min(left, box.left);
    top = Math.min(top, box.top);
    right = Math.max(right, box.right);
    bottom = Math.max(bottom, box.bottom);
  }
  if (left === Infinity) return { x: 0, y: 0, w: 0, h: 0 };
  if (!ctx?.scrollEl) {
    return {
      x: left + window.scrollX,
      y: top + window.scrollY,
      w: right - left,
      h: bottom - top,
    };
  }
  const port = (ctx.ionHost ?? ctx.scrollEl).getBoundingClientRect();
  const { scrollEl } = ctx;
  return {
    x: left - port.left + scrollEl.scrollLeft,
    y: top - port.top + scrollEl.scrollTop,
    w: right - left,
    h: bottom - top,
  };
}

export function exportPageRect(el: Element, ctx: ExportScrollContext | null) {
  const box = boxOf(el);
  if (!ctx?.scrollEl) {
    return {
      x: box.left + window.scrollX,
      y: box.top + window.scrollY,
      w: box.width,
      h: box.height,
    };
  }
  const { scrollEl, ionHost } = ctx;
  const port = (ionHost ?? scrollEl).getBoundingClientRect();
  return {
    x: box.left - port.left + scrollEl.scrollLeft,
    y: box.top - port.top + scrollEl.scrollTop,
    w: box.width,
    h: box.height,
  };
}

export function isIonicShell() {
  return !!document.querySelector('ion-app');
}