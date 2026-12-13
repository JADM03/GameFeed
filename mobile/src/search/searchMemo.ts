import type { RegionCode } from '@shared/regions';
import { searchStore, type StoreHit, type StoreLang, type StoreOpts } from '../steam/storeApi';

const MAX_ENTRIES = 50;
const memo = new Map<string, Promise<StoreHit[]>>();

/** Forgets every remembered search (tests). */
export function clearSearchMemo(): void { memo.clear(); }

/**
 * searchStore, shared per (term, region, language) for the session: the search screen and the search feed
 * reuse one request, in flight or finished. Empty answers and failures are forgotten so a retry asks again.
 * The shared request is never aborted by a caller; a caller that aborts just stops waiting (and gets nothing).
 */
export function searchStoreMemo(
  term: string, region: RegionCode, lang: StoreLang, opts?: Pick<StoreOpts, 'signal'>,
): Promise<StoreHit[]> {
  const key = `${region}|${lang}|${term}`;
  let p = memo.get(key);
  if (!p) {
    const own: Promise<StoreHit[]> = searchStore(term, region, lang, {});
    p = own;
    memo.set(key, own);
    if (memo.size > MAX_ENTRIES) memo.delete(memo.keys().next().value as string);
    own.then(
      (hits) => { if (hits.length === 0 && memo.get(key) === own) memo.delete(key); },
      () => { if (memo.get(key) === own) memo.delete(key); },
    );
  }
  const signal = opts?.signal;
  if (!signal) return p;
  if (signal.aborted) return Promise.resolve([]);
  const shared = p;
  return new Promise<StoreHit[]>((resolve, reject) => {
    const onAbort = () => resolve([]);
    signal.addEventListener('abort', onAbort, { once: true });
    shared.then(resolve, reject).finally(() => signal.removeEventListener('abort', onAbort));
  });
}
