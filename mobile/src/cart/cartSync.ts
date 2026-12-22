import { sameItem, type CartItem, type CartState } from './cart';
import type { CartRemote } from './cartRemote';
import { syncLww, type ReconcileDeps } from '../sync/lww';

export type SyncDeps = Omit<ReconcileDeps<CartItem>, 'same'> & { remote: CartRemote };

/** Merges the local cart with the one in the account, pushes the local changes and returns the merged cart. */
export function syncCart(uid: string, local: CartState, deps: SyncDeps): Promise<CartState> {
  return syncLww(uid, local, { ...deps, same: sameItem });
}
