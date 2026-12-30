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

function walkScrollables(fn: (el: HTMLElement) => void) {
  const walk = (root: ParentNode) => {
    if (root instanceof HTMLElement) {
      fn(root);
      if (root.shadowRoot) walk(root.shadowRoot);
    }
    for (const child of root.children) walk(child);
  };
  walk(document.documentElement);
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

async function measureIonPageHeight(
  host: IonContentHost,
  scrollEl: HTMLElement,
): Promise<number> {
  const fromScrollHeight = scrollEl.scrollHeight;
  if (typeof host.scrollToBottom === 'function') {
    try {
      await host.scrollToBottom(0);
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
  if (typeof host.scrollToTop === 'function') await host.scrollToTop(0);
  else scrollEl.scrollTop = 0;
  await wait(120);
  return height;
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

/** Picks window or an inner scroller (visible ion-content first) for full-page capture. */
export async function detectExportScroller(): Promise<ExportScrollContext> {
  const doc = document.documentElement;
  const body = document.body;
  const docH = Math.max(doc.scrollHeight, body?.scrollHeight ?? 0, window.innerHeight);
  const docW = Math.max(doc.scrollWidth, body?.scrollWidth ?? 0, window.innerWidth);
  const docScrolls = docH > window.innerHeight + 2;

  let ionHost: IonContentHost | null = null;
  let ionScroll: HTMLElement | null = null;
  let bestScore = 0;

  for (const ion of document.querySelectorAll('ion-content')) {
    const scrollEl = await ionScrollElement(ion);
    if (!scrollEl) continue;
    const extra = scrollEl.scrollHeight - scrollEl.clientHeight;
    if (extra <= 2) continue;
    const score = visibleArea(ion) + extra;
    if (score <= bestScore) continue;
    bestScore = score;
    ionHost = ion as IonContentHost;
    ionScroll = scrollEl;
  }

  const overflow = largestOverflowScroller();
  const inner = ionScroll ?? overflow;
  const host = ionHost;

  if (!inner) {
    return emptyContext(docW, docH);
  }

  const innerExtra = inner.scrollHeight - inner.clientHeight;
  const useInner =
    innerExtra > 2 && (!docScrolls || inner.scrollHeight > docH + 40 || (ionScroll && innerExtra > 40));

  if (!useInner) {
    return emptyContext(docW, docH);
  }

  const pageHeight = host
    ? await measureIonPageHeight(host, inner)
    : Math.max(inner.scrollHeight, window.innerHeight);

  const port = (host ?? inner).getBoundingClientRect();
  const portW = Math.max(1, Math.min(port.width, window.innerWidth - Math.max(0, port.left)));

  return {
    scrollEl: inner,
    ionHost: host,
    pageWidth: Math.max(inner.scrollWidth, inner.clientWidth, portW),
    pageHeight,
  };
}

/** Visible scrollport in viewport CSS pixels (crop captures here when the document does not scroll). */
export function exportScrollClip(ctx: ExportScrollContext | null) {
  if (!ctx?.scrollEl) return null;
  const port = (ctx.ionHost ?? ctx.scrollEl).getBoundingClientRect();
  const x = Math.max(0, port.left);
  const y = Math.max(0, port.top);
  const right = Math.min(window.innerWidth, port.right);
  const bottom = Math.min(window.innerHeight, port.bottom);
  const w = Math.max(1, right - x);
  const h = Math.max(1, bottom - y);
  return { x, y, w, h };
}

export async function scrollExportTo(ctx: ExportScrollContext | null, y: number): Promise<number> {
  const scrollEl = ctx?.scrollEl ?? null;
  const host = ctx?.ionHost ?? null;

  if (host && typeof host.scrollToPoint === 'function') {
    try {
      await host.scrollToPoint(0, y, 0);
      await wait(50);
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
    return Math.min(Math.max(0, y), max);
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