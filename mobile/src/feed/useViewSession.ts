import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { isStub, type FeedEntry } from './entry';
import type { SignalKind } from './profile';
import { signalsForView } from './signals';
import type { ViewTracker } from './viewTracker';

interface Args {
  tracker: ViewTracker;
  items: FeedEntry[];
  paused: boolean;
  record(kind: SignalKind, genres: string[]): void;
  markSeen(appid: number): void;
  /** Genres a store game turned out to have; a store game is only counted once they are known. */
  genresOf?(appid: number): string[] | undefined;
}

interface ViewSession {
  active: number;
  onActiveChange(index: number): void;
  /**
   * Call together with a change that replaces the list (a new filter): back to index 0, new view.
   * The interrupted view is discarded (no signals, not marked seen): the user left it to pick a
   * filter, not because of the game.
   */
  reset(): void;
}

/**
 * Owns the active index and the view being measured. Changing the active item finishes the
 * current view, turns it into profile signals and marks it seen, then starts the next view.
 */
export function useViewSession({ tracker, items, paused, record, markSeen, genresOf }: Args): ViewSession {
  const [active, setActive] = useState(0);
  // Bumped by reset() so the first item of the new list is started even if it is the same game.
  const [generation, setGeneration] = useState(0);

  useEffect(() => { if (paused) tracker.pause(); else tracker.resume(); }, [paused, tracker]);

  // The game whose view the tracker is measuring.
  const viewing = useRef<FeedEntry | null>(null);
  const startView = useCallback((game: FeedEntry) => {
    viewing.current = game;
    tracker.start(game.appid);
  }, [tracker]);

  const finishView = useCallback(() => {
    const done = tracker.finish();
    const game = viewing.current;
    viewing.current = null;
    if (done && game && done.appid === game.appid) {
      const genres = isStub(game) ? genresOf?.(game.appid) : game.genres;
      if (genres) for (const kind of signalsForView(done.stats)) record(kind, genres);
      markSeen(done.appid);
    }
  }, [tracker, record, markSeen, genresOf]);

  const discardView = useCallback(() => {
    tracker.finish();
    viewing.current = null;
  }, [tracker]);

  // The first item, or another one that took the place of the item on screen: that view was cut short, so it counts
  // for nothing. A layout effect, so the new view exists before the item's own effects report to the tracker.
  const current = items[active];
  useLayoutEffect(() => {
    if (!current) return;
    if (viewing.current !== null && viewing.current.appid !== current.appid) discardView();
    if (viewing.current === null) startView(current);
  }, [current, generation, startView, discardView]);

  // Called from the scroll handler (not an effect) so the new view is started before the newly
  // active item's own effects report anything to the tracker.
  const onActiveChange = useCallback((next: number) => {
    if (next === active || !items[next]) return;
    finishView();
    startView(items[next]);
    setActive(next);
  }, [active, items, finishView, startView]);

  const reset = useCallback(() => {
    discardView();
    setActive(0);
    setGeneration((g) => g + 1);
  }, [discardView]);

  return { active, onActiveChange, reset };
}
