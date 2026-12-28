/** Handles messages from the content script: hello, snapshot, click, elementAction. */
import { hash } from '../shared/hash';
import { ContentMsg, ContentReply } from '../shared/messages';
import { originOf } from '../shared/normalize';
import {
  applySnapshot,
  contextCoverage,
  ctxNodeId,
  elementIdOf,
  registerClick,
  resolveNoop,
  snapshotInterruptDismiss,
  upsertElements,
} from '../shared/sitemap';
import {
  runtime,
  ready,
  persistTabs,
  getMap,
  persistMap,
  enqueue,
  ensureState,
  pushFeed,
  NOOP_WAIT_MS,
} from './state';
import { configFor, pushConfig, updateBadge, broadcast, afterMutation } from './messaging';
import { captureNodeShot, captureClickShot } from './screenshots';
import { scheduleNoopCheck } from './pending';

// ------------------------------------------------------------------ content messages

export async function handleContent(
  msg: ContentMsg,
  sender: chrome.runtime.MessageSender,
): Promise<ContentReply> {
  await ready;
  const tab = sender.tab;
  if (!tab?.id || !tab.url) return {};
  const tabId = tab.id;
  const origin = originOf(tab.url);
  if (!origin) return {};

  return enqueue(tabId, async (): Promise<ContentReply> => {
    const st = ensureState(tabId, origin);
    const map = await getMap(origin);
    const now = Date.now();

    switch (msg.type) {
      case 'hello': {
        const config = await configFor(origin);
        void updateBadge(tabId, origin);
        return { config };
      }

      case 'snapshot': {
        if (!runtime.recording[origin]) return {};
        if (st.pending && now > st.pending.deadline) {
          const el = map.elements[st.pending.elementId];
          if (el && resolveNoop(map, el.id)) {
            pushFeed(origin, [
              {
                kind: 'noop',
                text: `Click did nothing observable: "${el.label || el.tag}"`,
                ts: now,
              },
            ]);
          }
          st.pending = null;
        }
        const res = applySnapshot(
          map,
          { ...msg.snap, ts: now, loggedIn: runtime.settings.loggedIn },
          st.ctx,
          st.pending,
        );
        if (res.consumed || (res.ctxChanged && st.pending)) st.pending = null;
        st.ctx = res.ctx;
        pushFeed(origin, res.changes);
        persistTabs();
        persistMap(origin);
        broadcast(origin);

        const cid = ctxNodeId(res.ctx);
        if (!map.nodes[cid].shot) void captureNodeShot(tabId, origin, cid);
        const coverage = contextCoverage(map, res.ctx);
        void updateBadge(tabId, origin, coverage);
        return { coverage };
      }

      case 'click': {
        if (!runtime.recording[origin] || !st.ctx) return {};
        if (msg.interruptId) {
          snapshotInterruptDismiss(map, msg.interruptId, msg.el.selectors, msg.el.label);
          await afterMutation(origin);
          return { coverage: contextCoverage(map, st.ctx) };
        }
        const cid = ctxNodeId(st.ctx);
        const href = msg.el.href;
        const external = !!href && /^https?:/i.test(href) && originOf(href) !== origin;
        const el = registerClick(map, cid, msg.el, now, { external });
        if (external) {
          st.pending = null;
          pushFeed(origin, [
            {
              kind: 'external',
              text: `External link: "${el.label || el.tag}" -> ${originOf(href!)}`,
              ts: now,
            },
          ]);
        } else {
          st.pending = { elementId: el.id, fromCtxId: cid, ts: now, deadline: now + NOOP_WAIT_MS };
          scheduleNoopCheck(tabId, now, NOOP_WAIT_MS + 50);
          if (!el.clickShot && tab.active)
            void captureClickShot(tabId, origin, el.id, {
              point: msg.point,
              viewport: msg.viewport,
            });
        }
        persistTabs();
        persistMap(origin);
        broadcast(origin);
        return { coverage: contextCoverage(map, st.ctx) };
      }

      case 'elementAction': {
        if (!st.ctx) return {};
        const cid = ctxNodeId(st.ctx);
        upsertElements(map, cid, [msg.el], now);
        const id = elementIdOf(cid, msg.el.fp);
        const el = map.elements[id];
        switch (msg.action) {
          case 'ignore':
            el.ignored = true;
            break;
          case 'unignore':
            delete el.ignored;
            break;
          case 'covered':
            el.manualCovered = true;
            break;
          case 'uncovered':
            delete el.manualCovered;
            break;
          case 'interrupt': {
            const root = msg.interruptRoot ?? [];
            const iid = `int|${msg.interruptType ?? 'other'}|${hash(root.map((s) => s.value).join('~'))}`;
            map.interrupts[iid] = {
              id: iid,
              type: msg.interruptType ?? 'other',
              label: msg.interruptLabel ?? 'interrupt',
              source: 'user',
              root,
              dismiss: msg.el.selectors,
              dismissLabel: msg.el.label,
              firstSeen: now,
              lastSeen: now,
            };
            delete map.elements[id];
            for (const e of Object.values(map.edges))
              if (e.elementId === id) delete map.edges[e.id];
            pushFeed(origin, [
              {
                kind: 'interrupt',
                text: `Tagged ${msg.interruptType} interrupt: ${msg.interruptLabel}`,
                ts: now,
              },
            ]);
            void pushConfig(origin);
            break;
          }
        }
        await afterMutation(origin);
        return { coverage: contextCoverage(map, st.ctx) };
      }
    }
  });
}
