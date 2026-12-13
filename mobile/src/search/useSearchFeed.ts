import type { CatalogGame } from '@shared/catalog';
import { useEffect, useMemo, useState } from 'react';
import type { CatalogData } from '../data/catalogClient';
import type { Platform } from '../feed/eligibility';
import type { FeedEntry, StoreStub } from '../feed/entry';
import type { Profile } from '../feed/profile';
import { search } from '../feed/search';
import type { SimilarOrigin } from '../feed/similar';
import { useSettings } from '../settings/SettingsProvider';
import { fetchLiveGame, type StoreHit } from '../steam/storeApi';
import { hitFor, rememberHits } from './hitCache';
import { searchStoreMemo } from './searchMemo';
import { storeLang } from './useStoreSearch';

export type SearchFeedParams = { mode: 'game'; appid: number } | { mode: 'query'; q: string };

/** Entries the query mode opens with before the similar games. */
const QUERY_LIMIT = 20;
/** The first entries describe what the user is after; the rest of a long list would dilute it. */
const MAX_ORIGINS = 5;
/** Catalog matches do not wait longer than this for the store. */
export const STORE_WAIT_MS = 2500;

const paramsKey = (p: SearchFeedParams) => (p.mode === 'game' ? `game:${p.appid}` : `query:${p.q}`);

const stubOfHit = (h: StoreHit): StoreStub => ({ kind: 'store', appid: h.appid, name: h.name, headerImage: h.image, tags: h.tags });

function originOf(e: FeedEntry): SimilarOrigin {
  return 'kind' in e ? { appid: e.appid, tags: e.tags ?? [], genres: [] } : { appid: e.appid, tags: e.tags ?? [], genres: e.genres ?? [] };
}

/**
 * What the search feed opens with. Mode `game`: the tapped game (a catalog game at once, a store game once
 * its page answers). Mode `query`: catalog matches, then store matches. `ready` turns true when that is known;
 * the store failing only means fewer entries.
 */
export function useSearchFeed(
  params: SearchFeedParams, data: CatalogData, profile: Profile, platform: Platform,
): { leading: FeedEntry[]; origins: SimilarOrigin[]; ready: boolean } {
  void profile; // hidden games are applied to the similar list by useFeed
  const { settings } = useSettings();
  const key = paramsKey(params);
  const [remote, setRemote] = useState<{ key: string; entries: FeedEntry[]; origins?: SimilarOrigin[] } | null>(null);

  const local = useMemo<CatalogGame[] | null>(() => {
    if (params.mode === 'game') {
      const found = data.catalog.games.find((g) => g.appid === params.appid);
      return found ? [found] : null;
    }
    return search(params.q, {
      games: data.catalog.games, prices: data.prices, platform, categories: [], label: () => '', limit: QUERY_LIMIT,
    }).games;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, data, platform]);

  // Mode game needs the store unless the catalog has the game; mode query always asks it.
  const needsStore = params.mode === 'query' || local === null;
  useEffect(() => {
    if (!needsStore) return;
    const ctrl = new AbortController();
    const lang = storeLang(settings.language);
    // Once the feed has started (an answer or the wait ran out), a later store answer is dropped: the list never reshuffles.
    let started = false;
    const finish = (entries: FeedEntry[], origins?: SimilarOrigin[]) => {
      if (started || ctrl.signal.aborted) return;
      started = true;
      setRemote({ key, entries, origins });
    };
    // Catalog matches do not wait for a slow store; with no match there is nothing to show yet, so the spinner stays
    // until the store answers (its requests have their own timeouts).
    const timer = params.mode === 'query' && (local?.length ?? 0) > 0 ? setTimeout(() => finish([]), STORE_WAIT_MS) : null;
    const run = async (): Promise<{ entries: FeedEntry[]; origins?: SimilarOrigin[] }> => {
      if (params.mode === 'game') {
        const live = await fetchLiveGame(params.appid, settings.region, lang, { signal: ctrl.signal });
        if (live.kind !== 'ok') {
          // An adult or unloadable game: nothing of it is shown, only what it is similar to.
          const known = hitFor(params.appid);
          return { entries: [], origins: known ? [{ appid: known.appid, tags: known.tags, genres: [] }] : undefined };
        }
        return { entries: [{ kind: 'store', appid: params.appid, name: live.game.name, headerImage: live.game.headerImage, tags: live.game.tags, tapped: true }] };
      }
      const hits = await searchStoreMemo(params.q, settings.region, lang, { signal: ctrl.signal });
      rememberHits(hits);
      const inCatalog = new Set(data.catalog.games.map((g) => g.appid));
      const room = Math.max(0, QUERY_LIMIT - (local?.length ?? 0));
      return { entries: hits.filter((h) => !inCatalog.has(h.appid)).slice(0, room).map(stubOfHit) };
    };
    run().catch((): { entries: FeedEntry[]; origins?: SimilarOrigin[] } => ({ entries: [] })).then((r) => finish(r.entries, r.origins));
    return () => { ctrl.abort(); if (timer) clearTimeout(timer); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, needsStore, settings.region, settings.language]);

  const fetched = needsStore && remote?.key === key ? remote.entries : null;
  const ready = !needsStore || fetched !== null;
  const leading = useMemo<FeedEntry[]>(() => [...(local ?? []), ...(fetched ?? [])], [local, fetched]);
  const extraOrigins = needsStore && remote?.key === key ? remote.origins : undefined;
  const origins = useMemo(() => extraOrigins ?? leading.slice(0, MAX_ORIGINS).map(originOf), [extraOrigins, leading]);
  return { leading, origins, ready };
}
