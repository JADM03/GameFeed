import type { KnownStore } from '../sync/known';
import { DEFAULT_TIMEOUT_MS, reconcile, withTimeout } from '../sync/lww';
import { sameFolder, sameGame, type SavedState } from './saved';
import type { SavedRemote } from './savedRemote';

interface SavedSyncDeps {
  remote: SavedRemote;
  /** Without them every sync reads the whole collections. */
  known?: { games: KnownStore; folders: KnownStore };
  /** Applies to each call separately. Defaults to 15000. */
  timeoutMs?: number;
  /** Checked after reading: when it returns false the sync stops without pushing. */
  isCurrent?: () => boolean;
}

/** Merges the local games and folders with those in the account, pushes the local changes in one batch and returns the merged state. */
export async function syncSaved(uid: string, local: SavedState, deps: SavedSyncDeps): Promise<SavedState> {
  const { remote, known, timeoutMs, isCurrent } = deps;
  const [games, folders] = await Promise.all([
    reconcile(
      uid, local.games, { check: remote.checkGames, pull: remote.pullGames },
      { same: sameGame, known: known?.games, timeoutMs, isCurrent },
    ),
    reconcile(
      uid, local.folders, { check: remote.checkFolders, pull: remote.pullFolders },
      { same: sameFolder, known: known?.folders, timeoutMs, isCurrent },
    ),
  ]);
  if (isCurrent && !isCurrent()) throw new Error('session changed during sync');
  if (games.toPush.length > 0 || folders.toPush.length > 0) {
    await withTimeout(remote.push(uid, { games: games.toPush, folders: folders.toPush }), timeoutMs ?? DEFAULT_TIMEOUT_MS);
  }
  await Promise.all([games.settle(), folders.settle()]);
  return { games: games.merged, folders: folders.merged };
}

function sameMap<T>(a: Record<string, T>, b: Record<string, T>, same: (x: T, y: T) => boolean): boolean {
  const ka = Object.keys(a);
  return ka.length === Object.keys(b).length && ka.every((k) => b[k] !== undefined && same(a[k], b[k]));
}

export function sameSaved(a: SavedState, b: SavedState): boolean {
  return sameMap(a.games, b.games, sameGame) && sameMap(a.folders, b.folders, sameFolder);
}
