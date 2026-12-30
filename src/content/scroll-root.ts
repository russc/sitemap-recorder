/**
 * Ionic / Angular apps often lock the document and scroll inside `ion-content`
 * (or another overflow container). Export uses window scroll unless we find one of those.
 */
import { boxOf } from './dom';

type IonContent = HTMLElement & { getScrollElement?: () => Promise<HTMLElement> };

const scrollableStyle = (el: HTMLElement) => {
  const s = getComputedStyle(el);
  const oy = s.overflowY;
  return oy === 'auto' || oy === 'scroll' || oy === 'overlay';
};

async function ionScrollElement(ion: Element): Promise<HTMLElement | null> {
  const host = ion as IonContent;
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

/** The overflow scroll area with the most scrollable content (excluding the document). */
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

export interface ExportScroller {
  /** null = use window scroll */
  el: HTMLElement | null;
  pageWidth: number;
  pageHeight: number;
}

/** Picks window or an inner scroller (ion-content first) for full-page capture. */
export async function detectExportScroller(): Promise<ExportScroller> {
  const doc = document.documentElement;
  const body = document.body;
  const docH = Math.max(doc.scrollHeight, body?.scrollHeight ?? 0, window.innerHeight);
  const docW = Math.max(doc.scrollWidth, body?.scrollWidth ?? 0, window.innerWidth);
  const docScrolls = docH > window.innerHeight + 2;

  let ionBest: HTMLElement | null = null;
  let ionExtra = 0;
  for (const ion of document.querySelectorAll('ion-content')) {
    const scrollEl = await ionScrollElement(ion);
    if (!scrollEl) continue;
    const extra = scrollEl.scrollHeight - scrollEl.clientHeight;
    if (extra > ionExtra) {
      ionExtra = extra;
      ionBest = scrollEl;
    }
  }

  const overflow = largestOverflowScroller();
  const inner = ionBest ?? overflow;
  if (!inner) {
    return { el: null, pageWidth: docW, pageHeight: docH };
  }

  const innerH = inner.scrollHeight;
  const innerExtra = innerH - inner.clientHeight;
  const useInner =
    innerExtra > 2 && (!docScrolls || innerH > docH + 40 || (ionBest && innerExtra > 80));

  if (!useInner) {
    return { el: null, pageWidth: docW, pageHeight: docH };
  }

  return {
    el: inner,
    pageWidth: Math.max(inner.scrollWidth, inner.clientWidth, window.innerWidth),
    pageHeight: Math.max(innerH, window.innerHeight),
  };
}

export function scrollExportTo(scroller: HTMLElement | null, y: number) {
  if (scroller) {
    scroller.scrollTop = y;
    scroller.scrollLeft = 0;
    scroller.dispatchEvent(new Event('scroll', { bubbles: true }));
    return scroller.scrollTop;
  }
  window.scrollTo({ left: 0, top: y, behavior: 'instant' });
  return window.scrollY;
}

/** Mark positions in the scroller's content coordinate system (page pixels for stitch). */
export function exportPageRect(el: Element, scroller: HTMLElement | null) {
  const box = boxOf(el);
  if (!scroller) {
    return {
      x: box.left + window.scrollX,
      y: box.top + window.scrollY,
      w: box.width,
      h: box.height,
    };
  }
  const port = scroller.getBoundingClientRect();
  return {
    x: box.left - port.left + scroller.scrollLeft,
    y: box.top - port.top + scroller.scrollTop,
    w: box.width,
    h: box.height,
  };
}