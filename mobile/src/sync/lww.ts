import { fingerprintOf, sameFingerprint, type Fingerprint } from './fingerprint';
import type { Known, KnownStore } from './known';

export interface Versioned { updatedAt: number; deleted: boolean }

/**
 * Per key the side with the greater updatedAt wins (a tie keeps local). Tombstones are items too,
 * so a removal only loses to a newer add. toPush holds the local winners that differ from remote.
 */
export function mergeLww<T extends Versioned>(
  local: Record<string, T>,
  remote: Record<string, T>,
  same: (a: T, b: T) => boolean,
): { merged: Record<string, T>; toPush: T[] } {
  const merged: Record<string, T> = { ...remote };
  const toPush: T[] = [];
  for (const [key, l] of Object.entries(local)) {
    const r = remote[key];
    if (r && r.updatedAt > l.updatedAt) continue;
    merged[key] = l;
    if (!r || !same(l, r)) toPush.push(l);
  }
  return { merged, toPush };
}

export function withTimeout<T>(p: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error('sync timed out')), ms);
  });
  return Promise.race([p, timeout]).finally(() => clearTimeout(timer));
}

/** Longest wait for the answer to «did anything change?» before reading everything. */
export const CHECK_TIMEOUT_MS = 5000;

/** Every readable document of a collection, and the fingerprint of the unreadable ones. */
export interface Pulled<T> { docs: Record<string, T>; skipped: Fingerprint }

/** One collection in the account. */
export interface LwwSource<T> {
  check(uid: string): Promise<Fingerprint>;
  pull(uid: string): Promise<Pulled<T>>;
}

export interface LwwRemote<T> extends LwwSource<T> {
  push(uid: string, items: T[]): Promise<void>;
}

export interface ReconcileDeps<T> {
  same: (a: T, b: T) => boolean;
  /** Without it every sync reads the whole collection. */
  known?: KnownStore;
  /** Applies to each call separately. Defaults to 15000. */
  timeoutMs?: number;
  /** Checked after reading: when it returns false the sync stops without pushing. */
  isCurrent?: () => boolean;
}

export interface Reconciled<T> {
  merged: Record<string, T>;
  /** The local changes the account does not have yet. */
  toPush: T[];
  /** Call once toPush is in the account: remembers what the server holds now. */
  settle(): Promise<void>;
}

export const DEFAULT_TIMEOUT_MS = 15000;

export function timesOf(docs: Record<string, Versioned>): Record<string, number> {
  return Object.fromEntries(Object.entries(docs).map(([key, d]) => [key, d.updatedAt]));
}

/** The keys changed here since `times`; null when this device lost documents or holds older ones, so it must read them. */
function changedSince(local: Record<string, Versioned>, times: Record<string, number>): string[] | null {
  for (const [key, at] of Object.entries(times)) {
    if (!local[key] || local[key].updatedAt < at) return null;
  }
  return Object.keys(local).filter((key) => local[key].updatedAt !== times[key]);
}

/**
 * Brings a local map in step with a collection. First asks whether the collection is still as this device knew it: then
 * only the local changes are left to push. Otherwise, or without an answer, reads it whole and merges (see mergeLww).
 */
export async function reconcile<T extends Versioned>(
  uid: string, local: Record<string, T>, source: LwwSource<T>, deps: ReconcileDeps<T>,
): Promise<Reconciled<T>> {
  const ms = deps.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const stopIfStale = () => { if (deps.isCurrent && !deps.isCurrent()) throw new Error('session changed during sync'); };
  const finish = (merged: Record<string, T>, pushKeys: string[], before: Known, isNew: boolean): Reconciled<T> => ({
    merged,
    toPush: pushKeys.map((key) => merged[key]),
    async settle() {
      if (!deps.known || (!isNew && pushKeys.length === 0) || (deps.isCurrent && !deps.isCurrent())) return;
      const pushed = Object.fromEntries(pushKeys.map((key) => [key, merged[key].updatedAt]));
      await deps.known.save(uid, { times: { ...before.times, ...pushed }, skipped: before.skipped });
    },
  });

  const known = (await deps.known?.load(uid)) ?? null;
  const changed = known && changedSince(local, known.times);
  if (known && changed) {
    const server = await withTimeout(source.check(uid), Math.min(ms, CHECK_TIMEOUT_MS)).catch(() => null);
    stopIfStale();
    const { count, sum } = fingerprintOf(known.times);
    if (server && sameFingerprint(server, { count: count + known.skipped.count, sum: sum + known.skipped.sum })) {
      return finish(local, changed, known, false);
    }
  }

  const { docs, skipped } = await withTimeout(source.pull(uid), ms);
  stopIfStale();
  const { merged, toPush } = mergeLww(local, docs, deps.same);
  const pushing = new Set(toPush);
  return finish(merged, Object.keys(merged).filter((key) => pushing.has(merged[key])), { times: timesOf(docs), skipped }, true);
}

/** Reconciles a local map with the account (see reconcile), pushes the local changes and returns the merged map. */
export async function syncLww<T extends Versioned>(
  uid: string,
  local: Record<string, T>,
  deps: ReconcileDeps<T> & { remote: LwwRemote<T> },
): Promise<Record<string, T>> {
  const { merged, toPush, settle } = await reconcile(uid, local, deps.remote, deps);
  if (toPush.length > 0) await withTimeout(deps.remote.push(uid, toPush), deps.timeoutMs ?? DEFAULT_TIMEOUT_MS);
  await settle();
  return merged;
}
