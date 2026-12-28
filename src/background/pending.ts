/** The click that is waiting for its outcome (new page, overlay, no effect, external link). */
import { originOf } from '../shared/normalize';
import { resolveNoop } from '../shared/sitemap';
import {
  tabStates,
  ready,
  persistTabs,
  getMap,
  enqueue,
  pushFeed,
  NAVIGATION_WAIT_MS,
} from './state';
import { afterMutation } from './messaging';

// ------------------------------------------------------------------ pending clicks

export function scheduleNoopCheck(tabId: number, ts: number, delay: number) {
  setTimeout(
    () =>
      void enqueue(tabId, async () => {
        await ready;
        const st = tabStates.get(tabId);
        if (!st?.pending || st.pending.ts !== ts) return;
        const now = Date.now();
        if (now < st.pending.deadline)
          return scheduleNoopCheck(tabId, ts, st.pending.deadline - now + 50);
        const map = await getMap(st.origin);
        const el = map.elements[st.pending.elementId];
        if (el && resolveNoop(map, el.id)) {
          pushFeed(st.origin, [
            {
              kind: 'noop',
              text: `Click did nothing observable: "${el.label || el.tag}"`,
              ts: now,
            },
          ]);
        }
        st.pending = null;
        persistTabs();
        await afterMutation(st.origin);
      }),
    delay,
  );
}

export async function markNavigating(tabId: number, url: string) {
  await ready;
  await enqueue(tabId, async () => {
    const st = tabStates.get(tabId);
    if (!st?.pending) return;
    const o = originOf(url);
    if (o && o !== st.origin) {
      const map = await getMap(st.origin);
      const el = map.elements[st.pending.elementId];
      if (el) {
        el.externalClicks++;
        pushFeed(st.origin, [
          {
            kind: 'external',
            text: `External link: "${el.label || el.tag}" -> ${o}`,
            ts: Date.now(),
          },
        ]);
      }
      st.pending = null;
      persistTabs();
      await afterMutation(st.origin);
    } else {
      st.pending.navigating = true;
      st.pending.deadline = Date.now() + NAVIGATION_WAIT_MS;
      persistTabs();
    }
  });
}
