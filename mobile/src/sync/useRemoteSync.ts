import { useCallback, useEffect, useRef } from 'react';

const SYNC_DEBOUNCE_MS = 2000;

interface Args<S> {
  uid: string | null;
  /** The stored state has loaded; nothing syncs before that. */
  ready(): boolean;
  read(): S;
  write(next: S): void;
  /** Pulls, merges and pushes; null when there is no remote. */
  sync(uid: string, local: S, isCurrent: () => boolean): Promise<S> | null;
  merge(local: S, remote: S): S;
  same(a: S, b: S): boolean;
}

export interface RemoteSync {
  syncNow(): void;
  /** Call after every local change: syncs once the changes pause. */
  schedule(): void;
  cancel(): void;
  /** Resolves once the account has every local change (at once when nothing changed); rejects when a sync fails. */
  flush(): Promise<void>;
}

/** Keeps a local state and its copy in the account in step. Never two syncs at once; results for another account are discarded. */
export function useRemoteSync<S>(args: Args<S>): RemoteSync {
  const live = useRef(args);
  live.current = args;
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => { alive.current = false; };
  }, []);

  const running = useRef<Promise<void> | null>(null);
  const again = useRef(false);
  // Local changes counted so far, and how many of them the account is known to have.
  const changes = useRef(0);
  const synced = useRef<{ uid: string; changes: number } | null>(null);

  const start = useCallback(function start(): Promise<void> | null {
    const { uid, ready, read, sync } = live.current;
    if (uid === null || !ready() || !alive.current) return null;
    const isCurrent = () => live.current.uid === uid;
    const at = changes.current;
    const result = sync(uid, read(), isCurrent);
    if (result === null) return null;
    again.current = false;
    const run = result
      .then((merged) => {
        if (!alive.current || !isCurrent()) return;
        synced.current = { uid, changes: at };
        // Merged against the latest state, so local changes made during the sync are kept.
        const { merge, same, write } = live.current;
        const latest = live.current.read();
        const next = merge(latest, merged);
        if (!same(next, latest)) write(next);
      })
      .finally(() => {
        running.current = null;
        if (again.current) start()?.catch(() => {});
      });
    running.current = run;
    return run;
  }, []);

  const syncNow = useCallback(() => {
    // A trigger during a sync repeats it when it finishes.
    if (running.current !== null) { again.current = true; return; }
    start()?.catch(() => {});
  }, [start]);

  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const cancel = useCallback(() => {
    if (timer.current !== null) clearTimeout(timer.current);
    timer.current = null;
  }, []);
  const schedule = useCallback(() => {
    changes.current += 1;
    cancel();
    timer.current = setTimeout(() => { timer.current = null; syncNow(); }, SYNC_DEBOUNCE_MS);
  }, [cancel, syncNow]);
  useEffect(() => cancel, [cancel]);

  const flush = useCallback(async () => {
    const { uid } = live.current;
    const pending = () => live.current.uid === uid && (synced.current?.uid !== uid || synced.current.changes !== changes.current);
    while (pending()) {
      // A sync under way may have started before the last change: wait for it, then look again.
      if (running.current !== null) { await running.current.catch(() => {}); continue; }
      const run = start();
      if (run === null) return;
      await run;
    }
  }, [start]);

  return { syncNow, schedule, cancel, flush };
}
