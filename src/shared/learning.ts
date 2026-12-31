/**
 * "Learning": every name you confirm is remembered together with the signature
 * of the element, and later elements that look similar are *suggested* with that
 * name. Suggestions are never saved by themselves; accepting or rejecting one
 * feeds back into the examples.
 *
 * All functions are pure and return new arrays.
 */
import { hash } from './hash';
import {
  Confidence,
  Signature,
  confidenceOf,
  signatureKey,
  similarity,
  MEDIUM_CONFIDENCE,
} from './signature';
import { ElementKind, LearnedExample, nameKey } from './types';

export interface Suggestion {
  name: string;
  score: number;
  confidence: Confidence;
  /** the variant that was used with this name for the closest example */
  variant?: string;
  /** what the closest example was marked as */
  kind?: ElementKind;
  /** other names that were also used for similar elements, most frequent first */
  alternatives: string[];
}

const exampleId = (signature: Signature, name: string) =>
  'ex' + hash(signatureKey(signature) + '|' + nameKey(name));

function upsert(
  learned: LearnedExample[],
  signature: Signature,
  name: string,
  now: number,
  change: (example: LearnedExample) => void,
  variant?: string,
  kind?: ElementKind,
): LearnedExample[] {
  const id = exampleId(signature, name);
  const existing = learned.find((e) => e.id === id);
  if (existing) {
    const next = { ...existing, name, lastSeen: now };
    if (variant !== undefined) next.variant = variant || undefined;
    if (kind) next.kind = kind;
    change(next);
    return learned.map((e) => (e.id === id ? next : e));
  }
  const created: LearnedExample = {
    id,
    signature,
    name,
    accepted: 0,
    rejected: 0,
    lastSeen: now,
  };
  if (variant) created.variant = variant;
  if (kind) created.kind = kind;
  change(created);
  return [...learned, created];
}

/** You labelled (or accepted a suggestion for) an element. */
export function recordAccepted(
  learned: LearnedExample[],
  signature: Signature,
  name: string,
  now = Date.now(),
  variant?: string,
  kind?: ElementKind,
): LearnedExample[] {
  if (kind === 'area') return learned;
  return upsert(
    learned,
    signature,
    name,
    now,
    (e) => {
      e.accepted += 1;
    },
    variant,
    kind,
  );
}

/** You rejected `name` as a suggestion for an element with this signature. */
export function recordRejected(
  learned: LearnedExample[],
  signature: Signature,
  name: string,
  now = Date.now(),
): LearnedExample[] {
  return upsert(learned, signature, name, now, (e) => {
    e.rejected += 1;
  });
}

/** A name was changed everywhere: fold its examples into the new name. */
export function renameExamples(
  learned: LearnedExample[],
  from: string,
  to: string,
): LearnedExample[] {
  if (nameKey(from) === nameKey(to)) {
    return learned.map((e) => (nameKey(e.name) === nameKey(from) ? { ...e, name: to } : e));
  }
  let result = learned.filter((e) => nameKey(e.name) !== nameKey(from));
  for (const e of learned.filter((x) => nameKey(x.name) === nameKey(from))) {
    result = upsert(
      result,
      e.signature,
      to,
      e.lastSeen,
      (target) => {
        target.accepted += e.accepted;
        target.rejected += e.rejected;
      },
      e.variant,
      e.kind,
    );
  }
  return result;
}

export const deleteExample = (learned: LearnedExample[], id: string) =>
  learned.filter((e) => e.id !== id);

/** Examples from two sources (for example this site and the shared store), summed per example. */
export function mergeExamples(a: LearnedExample[], b: LearnedExample[]): LearnedExample[] {
  let result = a;
  for (const e of b) {
    result = upsert(
      result,
      e.signature,
      e.name,
      e.lastSeen,
      (target) => {
        target.accepted += e.accepted;
        target.rejected += e.rejected;
      },
      e.variant,
      e.kind,
    );
  }
  return result;
}

/** A rejection this close in similarity silences a name for the element. */
const REJECT_SIMILARITY = 0.95;

/**
 * Best guess for what an element with `signature` is called, or null.
 * Only components and properties you have accepted at least once are considered, and a name you
 * keep rejecting for a look-alike is not suggested again.
 */
export function suggest(learned: LearnedExample[], signature: Signature): Suggestion | null {
  const byName = new Map<
    string,
    { name: string; variant?: string; kind?: ElementKind; score: number; accepted: number }
  >();

  for (const e of learned) {
    // content areas are marked by hand: they are never suggested
    if (e.accepted <= 0 || e.kind === 'area') continue;
    const score = similarity(signature, e.signature);
    if (score < MEDIUM_CONFIDENCE) continue;
    const key = nameKey(e.name);
    const current = byName.get(key);
    if (!current || score > current.score) {
      byName.set(key, {
        name: e.name,
        variant: e.variant,
        kind: e.kind,
        score,
        accepted: e.accepted,
      });
    } else if (score === current.score) {
      current.accepted += e.accepted;
    }
  }

  const silenced = (name: string) =>
    learned.some(
      (e) =>
        nameKey(e.name) === nameKey(name) &&
        e.rejected > 0 &&
        e.rejected >= e.accepted &&
        similarity(signature, e.signature) >= REJECT_SIMILARITY,
    );

  const ranked = [...byName.values()]
    .filter((c) => !silenced(c.name))
    .sort((a, b) => b.score - a.score || b.accepted - a.accepted);
  if (!ranked.length) return null;

  const best = ranked[0];
  const confidence = confidenceOf(best.score);
  if (!confidence) return null;
  return {
    name: best.name,
    variant: best.variant,
    kind: best.kind,
    score: best.score,
    confidence,
    alternatives: ranked.slice(1).map((c) => c.name),
  };
}

/**
 * One component was renamed: take back the old name's credit for its
 * signature and give it to the new name.
 */
export function moveExample(
  learned: LearnedExample[],
  signature: Signature,
  from: string,
  to: string,
  now = Date.now(),
  variant?: string,
  kind?: ElementKind,
): LearnedExample[] {
  const id = exampleId(signature, from);
  const updated = learned
    .map((e) => (e.id === id ? { ...e, accepted: Math.max(0, e.accepted - 1) } : e))
    .filter((e) => e.accepted > 0 || e.rejected > 0);
  return recordAccepted(updated, signature, to, now, variant, kind);
}

/** Two copies of the same example (for example site and shared) count once: the larger one wins. */
export function unionExamples(a: LearnedExample[], b: LearnedExample[]): LearnedExample[] {
  const byId = new Map(a.map((e) => [e.id, e]));
  for (const e of b) {
    const current = byId.get(e.id);
    if (!current) byId.set(e.id, e);
    else
      byId.set(e.id, {
        ...current,
        accepted: Math.max(current.accepted, e.accepted),
        rejected: Math.max(current.rejected, e.rejected),
        lastSeen: Math.max(current.lastSeen, e.lastSeen),
      });
  }
  return [...byId.values()];
}
