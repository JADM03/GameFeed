import { useCallback, useMemo, useRef, type RefObject } from 'react';
import type { FeedEntry } from './entry';

/** Why a game must leave: hidden by the user, or a store game that must not show (adult, failed, not sold here). */
export type GoneReason = 'hidden' | 'dropped' | null;

/** What was decided for the entries of a list, by their index in it. A decision is final while the list lasts. */
export interface Decided { removed: ReadonlySet<number>; kept: ReadonlySet<number> }
export const UNDECIDED: Decided = { removed: new Set(), kept: new Set() };

/**
 * Only games still ahead leave the list, so the page on screen never moves: a hidden game that is on screen or was
 * already passed stays. A dropped one also leaves while it is on screen (its page has nothing to show).
 */
export function decide(
  prev: Decided, built: readonly FeedEntry[], gone: (appid: number) => GoneReason, current: number, reached: number,
): Decided {
  let next: { removed: Set<number>; kept: Set<number> } | null = null;
  built.forEach((entry, i) => {
    if (prev.removed.has(i) || prev.kept.has(i)) return;
    const reason = gone(entry.appid);
    if (reason === null) return;
    next ??= { removed: new Set(prev.removed), kept: new Set(prev.kept) };
    const leaves = i > reached || (reason === 'dropped' && i === current);
    (leaves ? next.removed : next.kept).add(i);
  });
  return next ?? prev;
}

/** The entries of `built` to show. `onMove` must be told every change of the active index (of the shown list). */
export function useShownItems(built: FeedEntry[], gone: (appid: number) => GoneReason, active: RefObject<number>): { items: FeedEntry[]; onMove(index: number): void } {
  const list = useRef(built);
  const decided = useRef(UNDECIDED);
  // Furthest entry reached, as an index of `built`.
  const reached = useRef(0);
  const indexes = useRef<number[]>([]);

  const items = useMemo(() => {
    // More games were added at the end, or the list was rebuilt and everything starts again.
    if (list.current !== built && !list.current.every((e, i) => built[i] === e)) {
      decided.current = UNDECIDED;
      reached.current = 0;
      indexes.current = [];
    }
    list.current = built;
    decided.current = decide(decided.current, built, gone, indexes.current[active.current] ?? 0, reached.current);
    const { removed } = decided.current;
    indexes.current = built.map((_, i) => i).filter((i) => !removed.has(i));
    // When the page on screen left, the next one took its place.
    reached.current = Math.max(reached.current, indexes.current[active.current] ?? 0);
    return removed.size === 0 ? built : built.filter((_, i) => !removed.has(i));
  }, [built, gone, active]);

  const onMove = useCallback((index: number) => {
    reached.current = Math.max(reached.current, indexes.current[index] ?? 0);
  }, []);
  return { items, onMove };
}
