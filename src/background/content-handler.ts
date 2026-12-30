/** Handles messages from the content script: page sync, picking components, suggestions. */
import { moveExample, recordAccepted, recordRejected } from '../shared/learning';
import type { ContentMsg, ContentReply } from '../shared/messages';
import {
  addComponent,
  addProperty,
  copyProperties,
  deleteComponent,
  deleteProperty,
  patchComponent,
  renameComponent,
  setContentArea,
  setParent,
  setVariant,
} from '../shared/doc';
import { originOf, pageKeyOf } from '../shared/page-key';
import { nameKey } from '../shared/types';
import { updateLearned } from './learned';
import { afterMutation, broadcast, buildSync, updateBadge } from './messaging';
import { ensureTab, getDoc, persistTabs, ready, tabStates } from './state';

export async function handleContent(
  msg: ContentMsg,
  sender: chrome.runtime.MessageSender,
): Promise<ContentReply> {
  await ready;
  const tabId = sender.tab?.id;
  if (tabId === undefined) return {};

  if (msg.type === 'hello' || msg.type === 'pageChanged')
    return syncPage(tabId, msg.url, msg.title);

  const state = tabStates.get(tabId);
  if (!state) return {};
  const origin = state.origin;
  const doc = await getDoc(state.url, state.title);
  const key = doc.key;

  switch (msg.type) {
    case 'component:add': {
      const ids: string[] = [];
      const created: string[] = [];
      for (const draft of msg.drafts) {
        const result = addComponent(doc, draft);
        if (!result.ok) return { error: result.error };
        const { component } = result;
        for (const childId of draft.adoptIds ?? []) setParent(doc, childId, component.id);
        ids.push(component.id);

        if (result.created) {
          created.push(component.id);
          await updateLearned(origin, (l) =>
            recordAccepted(l, draft.signature, draft.name, Date.now(), draft.variant),
          );
        } else if (result.previousName && nameKey(result.previousName) !== nameKey(draft.name)) {
          const previous = result.previousName;
          await updateLearned(origin, (l) =>
            moveExample(l, draft.signature, previous, draft.name, Date.now(), draft.variant),
          );
        }
      }
      await afterMutation(key);
      return { ids, sync: await buildSync(state) };
    }

    case 'component:reject':
      await updateLearned(origin, (l) => recordRejected(l, msg.signature, msg.name));
      await afterMutation(key);
      return {};

    case 'component:update': {
      const result = renameComponent(doc, msg.id, msg.name);
      if (!result.ok) return { error: result.error };
      const { component, previousName } = result;
      if (msg.variant !== undefined) setVariant(doc, msg.id, msg.variant);
      if (msg.contentArea !== undefined) setContentArea(doc, msg.id, msg.contentArea);
      if (nameKey(previousName) !== nameKey(component.name)) {
        await updateLearned(origin, (l) =>
          moveExample(
            l,
            component.signature,
            previousName,
            component.name,
            Date.now(),
            component.variant,
          ),
        );
      }
      await afterMutation(key);
      return { sync: await buildSync(state) };
    }

    case 'property:add': {
      const result = addProperty(doc, msg.componentId, msg.property);
      if (!result.ok) return { error: result.error };
      await afterMutation(key);
      return { sync: await buildSync(state) };
    }

    case 'property:delete': {
      deleteProperty(doc, msg.componentId, msg.propertyId);
      await afterMutation(key);
      return { sync: await buildSync(state) };
    }

    case 'property:apply': {
      const changed = copyProperties(doc, msg.fromId, msg.toIds);
      await afterMutation(key);
      return { ids: changed, sync: await buildSync(state) };
    }

    case 'component:delete': {
      deleteComponent(doc, msg.id);
      await afterMutation(key);
      return { sync: await buildSync(state) };
    }

    case 'component:stale': {
      let changed = false;
      for (const id of msg.stale) {
        if (doc.components[id] && !doc.components[id].stale) {
          patchComponent(doc, id, { stale: true });
          changed = true;
        }
      }
      for (const id of msg.fresh) {
        if (doc.components[id]?.stale) {
          patchComponent(doc, id, { stale: undefined });
          changed = true;
        }
      }
      if (changed) await afterMutation(key);
      return {};
    }

    case 'suggestions': {
      if (JSON.stringify(state.suggestions) !== JSON.stringify(msg.items)) {
        state.suggestions = msg.items;
        persistTabs();
        broadcast(key);
      }
      return {};
    }
  }
}

/** The tab reported its URL: remember it and answer with what the page needs. */
async function syncPage(tabId: number, url: string, title: string): Promise<ContentReply> {
  const origin = originOf(url);
  if (!origin) return {};
  const previous = tabStates.get(tabId);
  const previousKey = previous?.origin === origin ? pageKeyOf(previous.url) : undefined;

  const state = ensureTab(tabId, origin, url, title);
  if (previousKey && previousKey !== pageKeyOf(url)) state.suggestions = [];
  persistTabs();
  broadcast(pageKeyOf(url));
  void updateBadge(tabId, state);
  return { sync: await buildSync(state) };
}
