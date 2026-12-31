/**
 * Runs in the page's MAIN world at document_start (registered by the service worker).
 *
 * The content script lives in an isolated world: it cannot see event listeners,
 * `customElements`, or when a shadow root is attached. This script watches those
 * things in the page's own world and reports them through the DOM, which both
 * worlds share:
 *
 * 1. Click listeners. Angular's `(click)`, Stencil/Ionic handlers and plain
 *    `addEventListener('click')` leave nothing in the markup. We remember which
 *    elements got such a listener and, when the content script asks (it fires
 *    `sitemap-recorder:flush` before every scan), mark them with `data-sr-click`.
 * 2. Late web components. `customElements.define()` and `attachShadow()` change
 *    what is on the page without touching the light DOM, so a MutationObserver
 *    on the document misses them. We fire `sitemap-recorder:hint` so the content
 *    script rescans.
 *
 * Nothing here changes page behaviour: every wrapper calls the original function
 * and swallows its own errors.
 */

import { CLICK_ATTR, FLUSH_EVENT, HINT_EVENT } from '../shared/hooks';

const INSTALLED = '__pageAnnotatorMainWorldHooks';

(() => {
  if ((globalThis as Record<string, unknown>)[INSTALLED]) return;
  (globalThis as Record<string, unknown>)[INSTALLED] = true;

  /** Listener types that make an element a click target. */
  const CLICK_LIKE = new Set(['click', 'pointerup', 'mouseup', 'touchend', 'auxclick']);

  /** Stop remembering new elements beyond this many (virtual lists can create endless nodes). */
  const MAX_TRACKED = 20000;

  // ---------------------------------------------------------------- hints

  let hintTimer: ReturnType<typeof setTimeout> | undefined;

  /** Tell the content script "something structural changed" (debounced). */
  function hint() {
    clearTimeout(hintTimer);
    hintTimer = setTimeout(() => document.dispatchEvent(new CustomEvent(HINT_EVENT)), 120);
  }

  // ---------------------------------------------------------------- click listeners

  const tracked = new Set<WeakRef<Element>>();
  const known = new WeakSet<Element>();

  function isTrackable(target: EventTarget): target is Element {
    try {
      if (!target || typeof target !== 'object') return false;
      const node = target as Node;
      if (node.nodeType !== Node.ELEMENT_NODE) return false;
      const el = node as Element;
      return el !== document.documentElement && el !== document.body;
    } catch {
      return false;
    }
  }

  function remember(target: EventTarget) {
    if (!isTrackable(target) || known.has(target) || tracked.size >= MAX_TRACKED) return;
    known.add(target);
    tracked.add(new WeakRef(target));
  }

  const originalAddEventListener = EventTarget.prototype.addEventListener;
  EventTarget.prototype.addEventListener = function (
    this: EventTarget,
    type: string,
    listener: EventListenerOrEventListenerObject | null,
    options?: boolean | AddEventListenerOptions,
  ) {
    try {
      if (typeof type === 'string' && CLICK_LIKE.has(type)) remember(this);
    } catch {
      /* never break the page */
    }
    // Reflect.apply keeps `this` and the real argument count (some engines are picky).
    return Reflect.apply(originalAddEventListener, this, arguments);
  };

  // `element.onclick = fn` is the same thing without addEventListener
  const onclick = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'onclick');
  if (onclick?.set) {
    Object.defineProperty(HTMLElement.prototype, 'onclick', {
      ...onclick,
      set(this: HTMLElement, handler: unknown) {
        try {
          if (handler) remember(this);
        } catch {
          /* */
        }
        onclick.set!.call(this, handler as EventListener | null);
      },
    });
  }

  /** Put the marker attribute on every tracked element that is still on the page. */
  function flush() {
    for (const ref of tracked) {
      const el = ref.deref();
      if (!el) {
        tracked.delete(ref);
      } else if (el.isConnected && !el.hasAttribute(CLICK_ATTR)) {
        // only write when missing: every attribute write is a mutation the content script reacts to
        try {
          el.setAttribute(CLICK_ATTR, '');
        } catch {
          /* e.g. elements still inside their own constructor */
        }
      }
    }
  }
  originalAddEventListener.call(document, FLUSH_EVENT, flush);

  // ---------------------------------------------------------------- web components

  const originalDefine = CustomElementRegistry.prototype.define;
  CustomElementRegistry.prototype.define = function (
    this: CustomElementRegistry,
    ...args: Parameters<CustomElementRegistry['define']>
  ) {
    const result = originalDefine.apply(this, args);
    hint();
    return result;
  };

  const originalAttachShadow = Element.prototype.attachShadow;
  Element.prototype.attachShadow = function (this: Element, init: ShadowRootInit) {
    const root = originalAttachShadow.call(this, init);
    hint();
    return root;
  };
})();