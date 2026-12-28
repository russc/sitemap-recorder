/**
 * Scripts that must run in the page's own (MAIN) world at document_start.
 * Content scripts live in an isolated world and cannot see these things.
 * Dynamic registration is used so the force-open script can be switched on and off.
 */

const HOOKS_ID = 'component-hooks';
const FORCE_OPEN_ID = 'force-open-shadow';

async function setRegistered(id: string, file: string, on: boolean, allFrames: boolean) {
  try {
    const existing = await chrome.scripting.getRegisteredContentScripts({ ids: [id] });
    if (!on) {
      if (existing.length) await chrome.scripting.unregisterContentScripts({ ids: [id] });
      return;
    }
    const script = {
      id,
      matches: ['<all_urls>'],
      js: [file],
      runAt: 'document_start' as const,
      world: 'MAIN' as const,
      allFrames,
      persistAcrossSessions: true,
    };
    // update instead of skipping: after an extension update the registered file may be stale
    if (existing.length) await chrome.scripting.updateContentScripts([script]);
    else await chrome.scripting.registerContentScripts([script]);
  } catch (e) {
    console.warn(`registering ${id} failed`, e);
  }
}

/**
 * Always on: reports click listeners, defined web components and new shadow roots
 * (see content/main-world-hooks.ts). Pages that were already open need a reload.
 */
export const ensureComponentHooks = () =>
  setRegistered(HOOKS_ID, 'main-world-hooks.js', true, false);

/** Optional: forces closed shadow roots open so they can be scanned (settings checkbox). */
export const applyForceOpen = (on: boolean) =>
  setRegistered(FORCE_OPEN_ID, 'main-world.js', on, true);
