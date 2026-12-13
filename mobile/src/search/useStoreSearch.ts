import { useEffect, useState } from 'react';
import type { RegionCode } from '@shared/regions';
import type { Language } from '../i18n/strings';
import { rememberHits } from './hitCache';
import { searchStoreMemo } from './searchMemo';
import type { StoreHit, StoreLang, StoreOpts } from '../steam/storeApi';

/** Pause after the last keystroke before the store is asked. */
export const STORE_SEARCH_DELAY_MS = 300;
const MIN_CHARS = 2;

export interface StoreSearchDeps {
  search?: (term: string, region: RegionCode, lang: StoreLang, opts?: StoreOpts) => Promise<StoreHit[]>;
}

export const storeLang = (language: Language): StoreLang => (language === 'es' ? 'spanish' : 'english');

/**
 * Live Steam results for the typed query. Waits for a pause, needs 2 non-blank characters, discards
 * superseded requests, hides games already in the catalog and yields no hits on any error. While a new term
 * loads, the previous term's hits stay on screen; they are replaced as soon as the new answer arrives.
 */
export function useStoreSearch(
  query: string,
  catalogIds: ReadonlySet<number>,
  region: RegionCode,
  language: Language,
  deps?: StoreSearchDeps,
): { hits: StoreHit[]; loading: boolean } {
  const [state, setState] = useState<{ term: string; hits: StoreHit[] }>({ term: '', hits: [] });
  const term = query.trim();
  const active = term.length >= MIN_CHARS;
  const search = deps?.search ?? searchStoreMemo;

  useEffect(() => {
    if (!active) {
      setState((s) => (s.term === '' ? s : { term: '', hits: [] }));
      return;
    }
    const ctrl = new AbortController();
    const timer = setTimeout(() => {
      search(term, region, storeLang(language), { signal: ctrl.signal })
        .catch((): StoreHit[] => [])
        .then((hits) => { if (ctrl.signal.aborted) return; rememberHits(hits); setState({ term, hits }); });
    }, STORE_SEARCH_DELAY_MS);
    return () => { clearTimeout(timer); ctrl.abort(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [term, active, region, language, search]);

  if (!active) return { hits: [], loading: false };
  const current = state.term === term;
  return { hits: state.hits.filter((h) => !catalogIds.has(h.appid)), loading: !current };
}
