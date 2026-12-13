import type { StoreHit } from '../steam/storeApi';

const hits = new Map<number, StoreHit>();

/** Store results seen this session, so a tapped hit that cannot be loaded still tells what it is similar to. */
export function rememberHits(list: readonly StoreHit[]): void {
  for (const h of list) hits.set(h.appid, h);
}
export const hitFor = (appid: number): StoreHit | undefined => hits.get(appid);
export function clearHits(): void { hits.clear(); }
