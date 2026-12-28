import { hash } from '../shared/hash';
import { HINT_EVENT } from '../shared/hooks';
import type {
  ContentConfig,
  ContentMsg,
  ContentReply,
  SnapshotPayload,
  ToContentMsg,
} from '../shared/messages';
import type { Coverage } from '../shared/types';
import {
  buildSelectors,
  closestInteractive,
  composedContains,
  composedParent,
  deepText,
  describe,
} from './dom';
import { Heatmap, HeatAction } from './heatmap';
import { ScanResult, ScannedElement, scan } from './scanner';

if (window.top === window && !(window as unknown as Record<string, unknown>).__sitemapRecorder) {
  (window as unknown as Record<string, unknown>).__sitemapRecorder = true;
  main();
}

function main() {
  let config: ContentConfig = { recording: false, heatmap: false, interrupts: [] };
  let lastScan: ScanResult | null = null;
  let lastDigest = '';
  let lastHref = location.href;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let firstTrigger = 0;
  let waitStart = 0;
  const observed = new WeakSet<ShadowRoot>();

  const heat = new Heatmap(onHeatAction);

  async function send(msg: ContentMsg): Promise<ContentReply | undefined> {
    try {
      return (await chrome.runtime.sendMessage(msg)) as ContentReply | undefined;
    } catch {
      return undefined; // extension reloaded or worker unavailable
    }
  }

  function applyReply(reply?: ContentReply) {
    if (!reply) return;
    if (reply.config) applyConfig(reply.config);
    if (reply.coverage !== undefined) heat.setCoverage(reply.coverage as Coverage | null);
  }

  function applyConfig(c: ContentConfig) {
    const wasRecording = config.recording;
    config = c;
    heat.setEnabled(c.heatmap && c.recording);
    if (c.recording && !wasRecording) {
      lastDigest = '';
      trigger(100);
    }
  }

  // ---------------------------------------------------------------- snapshots

  const mo = new MutationObserver(() => trigger());
  const moOpts: MutationObserverInit = {
    subtree: true,
    childList: true,
    attributes: true,
    characterData: true,
  };
  mo.observe(document, moOpts);

  function trigger(delay = 450) {
    if (!config.recording) return;
    const now = Date.now();
    if (!firstTrigger) {
      firstTrigger = now;
      waitStart = now;
    }
    clearTimeout(timer);
    const wait = Math.min(delay, Math.max(0, firstTrigger + 4000 - now));
    timer = setTimeout(() => void run(false), wait);
  }

  function transitioning(): boolean {
    return !!document.querySelector('.ion-page-invisible') && Date.now() - waitStart < 4000;
  }

  async function run(force: boolean) {
    if (!config.recording || document.visibilityState === 'hidden') {
      firstTrigger = 0;
      return;
    }
    if (transitioning()) {
      timer = setTimeout(() => void run(force), 150);
      return;
    }
    firstTrigger = 0;
    const href = location.href;
    const res = scan(config.interrupts);
    lastScan = res;
    for (const sr of res.shadowRoots) {
      if (!observed.has(sr)) {
        observed.add(sr);
        mo.observe(sr, moOpts);
      }
    }
    heat.setItems(res.elements);
    if (href !== location.href) return trigger(); // URL moved while scanning: restart the settle window

    const snap: SnapshotPayload = {
      url: href,
      title: document.title,
      overlay: res.overlay?.info ?? null,
      elements: res.elements.map((e) => e.input),
      hasPassword: res.hasPassword,
      interrupts: res.interrupts.map((i) => i.hit),
    };
    const digest = hash(
      [
        href,
        snap.title,
        snap.overlay?.sig ?? '',
        snap.elements
          .map((e) => e.fp)
          .sort()
          .join(','),
        snap.interrupts.map((i) => i.id).join(','),
      ].join('|'),
    );
    if (!force && digest === lastDigest) return;
    lastDigest = digest;
    applyReply(await send({ type: 'snapshot', snap }));
  }

  // URL changes (pushState, hash, Ionic router) are detected by polling + events
  setInterval(() => {
    if (location.href !== lastHref) {
      lastHref = location.href;
      trigger();
    }
  }, 250);
  setInterval(() => {
    if (config.recording) trigger(50); // safety rescan: lazy content, shadow DOM updates
  }, 2500);
  window.addEventListener('popstate', () => trigger());
  window.addEventListener('hashchange', () => trigger());
  const nav = (window as unknown as { navigation?: EventTarget }).navigation;
  nav?.addEventListener('navigatesuccess', () => trigger());

  // a web component was defined or a shadow root attached (reported by the main-world hooks)
  document.addEventListener(HINT_EVENT, () => trigger(150));

  for (const name of [
    'ionViewDidEnter',
    'ionViewDidLeave',
    'ionModalDidPresent',
    'ionModalDidDismiss',
    'ionPopoverDidPresent',
    'ionPopoverDidDismiss',
    'ionActionSheetDidPresent',
    'ionActionSheetDidDismiss',
    'ionAlertDidPresent',
    'ionAlertDidDismiss',
    'ionDidOpen',
    'ionDidClose',
  ]) {
    document.addEventListener(name, () => trigger(150), true);
  }

  // ---------------------------------------------------------------- clicks

  function findItem(el: Element): ScannedElement {
    return lastScan?.elements.find((e) => e.el === el) ?? { el, input: describe(el) };
  }

  async function onClick(e: MouseEvent) {
    if (!config.recording || heat.isHost(e.target)) return;
    if (e.type === 'auxclick' && e.button !== 1) return;
    const el = closestInteractive(e.composedPath());
    if (e.altKey && config.heatmap) {
      if (el) {
        e.preventDefault();
        e.stopImmediatePropagation();
        heat.openMenu(findItem(el), e.clientX, e.clientY);
      }
      return;
    }
    if (!el) return;
    const input = describe(el);
    const interruptHit = lastScan?.interrupts.find((i) => composedContains(i.el, el));
    if (!interruptHit) heat.markPending(input.fp);
    trigger(600);
    applyReply(
      await send({
        type: 'click',
        el: input,
        interruptId: interruptHit?.hit.id,
        point: { x: e.clientX, y: e.clientY },
        viewport: { w: window.innerWidth, h: window.innerHeight },
      }),
    );
  }
  document.addEventListener('click', (e) => void onClick(e), true);
  document.addEventListener('auxclick', (e) => void onClick(e), true);
  document.addEventListener(
    'contextmenu',
    (e) => {
      if (e.altKey && config.heatmap && config.recording) void onClick(e);
    },
    true,
  );

  function interruptRootFor(el: Element): Element {
    for (
      let cur: Element | null = el;
      cur && cur !== document.documentElement;
      cur = composedParent(cur)
    ) {
      const pos = getComputedStyle(cur).position;
      if (
        pos === 'fixed' ||
        pos === 'sticky' ||
        cur.matches('[role="dialog"],[role="alertdialog"],dialog,ion-modal,ion-alert,ion-popover')
      ) {
        return cur;
      }
    }
    return el;
  }

  async function onHeatAction(action: HeatAction, item: ScannedElement) {
    if (action.startsWith('interrupt-')) {
      const root = interruptRootFor(item.el);
      applyReply(
        await send({
          type: 'elementAction',
          action: 'interrupt',
          el: item.input,
          interruptType: action.replace('interrupt-', '') as 'consent' | 'login' | 'other',
          interruptRoot: buildSelectors(root, ''),
          interruptLabel: deepText(root, 50) || root.localName,
        }),
      );
      lastDigest = '';
      trigger(100);
      return;
    }
    applyReply(await send({ type: 'elementAction', action: action as 'ignore', el: item.input }));
  }

  // ---------------------------------------------------------------- messages from the background

  chrome.runtime.onMessage.addListener((msg: ToContentMsg, _sender, sendResponse) => {
    switch (msg.type) {
      case 'config':
        applyConfig(msg.config);
        break;
      case 'coverage':
        heat.setCoverage(msg.coverage);
        break;
      case 'prepareShot':
        heat.setHidden(true);
        setTimeout(() => sendResponse(true), 80);
        return true;
      case 'restoreShot':
        heat.setHidden(false);
        break;
      case 'rescan':
        lastDigest = '';
        void run(true);
        break;
    }
    sendResponse(true);
    return false;
  });

  void send({ type: 'hello' }).then((r) => {
    applyReply(r);
    if (config.recording) trigger(300);
  });
}
