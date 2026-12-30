/** Keeps the learned examples of a site up to date. */
import type { LearnedExample } from '../shared/types';
import { runtime, saveLearned } from './state';

export const learnedFor = (origin: string): LearnedExample[] => runtime.learned[origin] ?? [];

export async function updateLearned(
  origin: string,
  change: (examples: LearnedExample[]) => LearnedExample[],
) {
  runtime.learned[origin] = change(learnedFor(origin));
  await saveLearned();
}
