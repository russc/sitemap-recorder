/** Keeps the learned examples of a site (and the shared copy, when sharing is on) up to date. */
import type { LearnedExample } from '../shared/types';
import { getMap, persistMap, runtime, saveSharedLearned } from './state';

/** Applies the same change to this site's examples and, if enabled, to the shared ones. */
export async function updateLearned(
  origin: string,
  change: (examples: LearnedExample[]) => LearnedExample[],
) {
  const map = await getMap(origin);
  map.learned = change(map.learned);
  persistMap(origin);
  if (runtime.settings.shareLearning) {
    runtime.sharedLearned = change(runtime.sharedLearned);
    await saveSharedLearned();
  }
}
