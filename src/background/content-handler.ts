/** Handles messages from the content script: page sync, picking components, suggestions. */
import { moveExample, recordAccepted, recordRejected } from '../shared/learning';
import type { ContentMsg, ContentReply } from '../shared/messages';
import { originOf } from '../shared/normalize';
import {
  addComponent,
  addProperty,
  copyProperties,
  deleteComponent,
  deleteProperty,
  patchComponent,
  renameComponent,
  routeFor,
  setParent,
  setVariant,
} from '../shared/sitemap';
import { nameKey } from '../shared/types';
import { deleteShotBlob } from '../shared/db';
import { updateLearned } from './learned';
import { afterMutation, broadcast, buildSync, updateBadge } from './messaging';
import { captureComponentShot } from './screenshots';
import { ensureTab, getMap, persistTabs, ready, tabStates, workingPage } from './state';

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

  switch (msg.type) {
    case 'component:add': {
      const map = await getMap(origin);
      const page = workingPage(map, state);
      if (!page) return { error: 'Add this page to the map first.' };

      const ids: string[] = [];
      const created: string[] = [];
      for (const draft of msg.drafts) {
        const result = addComponent(map, { pageId: page.id, ...draft });
        if (!result.ok) return { error: result.error };
        const { component } = result;
        for (const childId of draft.adoptIds ?? []) setParent(map, childId, component.id);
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
      await afterMutation(origin);
      for (const id of created) void captureComponentShot(tabId, origin, id);
      return { ids, sync: await buildSync(state) };
    }

    case 'component:reject':
      await updateLearned(origin, (l) => recordRejected(l, msg.signature, msg.name));
      await afterMutation(origin);
      return {};

    case 'component:update': {
      const map = await getMap(origin);
      const result = renameComponent(map, msg.id, msg.name);
      if (!result.ok) return { error: result.error };
      const { component, previousName } = result;
      if (msg.variant !== undefined) setVariant(map, msg.id, msg.variant);
      if (msg.container !== undefined)
        patchComponent(map, msg.id, { container: msg.container || undefined });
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
      await afterMutation(origin);
      return { sync: await buildSync(state) };
    }

    case 'property:add': {
      const map = await getMap(origin);
      const result = addProperty(map, msg.componentId, msg.property);
      if (!result.ok) return { error: result.error };
      await afterMutation(origin);
      return { sync: await buildSync(state) };
    }

    case 'property:delete': {
      const map = await getMap(origin);
      deleteProperty(map, msg.componentId, msg.propertyId);
      await afterMutation(origin);
      return { sync: await buildSync(state) };
    }

    case 'property:apply': {
      const map = await getMap(origin);
      const changed = copyProperties(map, msg.fromId, msg.toIds);
      await afterMutation(origin);
      return { ids: changed, sync: await buildSync(state) };
    }

    case 'component:delete': {
      const map = await getMap(origin);
      const shot = deleteComponent(map, msg.id);
      if (shot) void deleteShotBlob(shot);
      await afterMutation(origin);
      return { sync: await buildSync(state) };
    }

    case 'component:stale': {
      const map = await getMap(origin);
      let changed = false;
      for (const id of msg.stale) {
        if (map.components[id] && !map.components[id].stale) {
          patchComponent(map, id, { stale: true });
          changed = true;
        }
      }
      for (const id of msg.fresh) {
        if (map.components[id]?.stale) {
          patchComponent(map, id, { stale: undefined });
          changed = true;
        }
      }
      if (changed) await afterMutation(origin);
      return {};
    }

    case 'suggestions': {
      if (JSON.stringify(state.suggestions) !== JSON.stringify(msg.items)) {
        state.suggestions = msg.items;
        persistTabs();
        broadcast(origin);
      }
      return {};
    }
  }
}

/** The tab reported its URL: remember it and answer with what the page needs. */
async function syncPage(tabId: number, url: string, title: string): Promise<ContentReply> {
  const origin = originOf(url);
  if (!origin) return {};
  const map = await getMap(origin);
  const previous = tabStates.get(tabId);
  const previousUrl = previous?.origin === origin ? previous.url : undefined;

  const state = ensureTab(tabId, origin, url, title);
  if (previousUrl && routeFor(map, previousUrl) !== routeFor(map, url)) {
    state.workingPageId = undefined;
    state.suggestions = [];
  }
  persistTabs();
  broadcast(origin);
  void updateBadge(tabId, state);
  return { sync: await buildSync(state) };
}
