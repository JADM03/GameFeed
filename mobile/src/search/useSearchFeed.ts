import type { CatalogGame } from '@shared/catalog';
import { useEffect, useMemo, useState } from 'react';
import type { CatalogData } from '../data/catalogClient';
import type { Platform } from '../feed/eligibility';
import type { FeedEntry, StoreStub } from '../feed/entry';
import type { Profile } from '../feed/profile';
import { search } from '../feed/search';
import type { SimilarOrigin } from '../feed/similar';
import { useSettings } from '../settings/SettingsProvider';
import { fetchLiveGame, searchStore, type StoreHit } from '../steam/storeApi';
import { storeLang } from './useStoreSearch';

export type SearchFeedParams = { mode: 'game'; appid: number } | { mode: 'query'; q: string };

/** Entries the query mode opens with before the similar games. */
const QUERY_LIMIT = 20;
/** The first entries describe what the user is after; the rest of a long list would dilute it. */
const MAX_ORIGINS = 5;

const paramsKey = (p: SearchFeedParams) => (p.mode === 'game' ? `game:${p.appid}` : `query:${p.q}`);

const stubOfHit = (h: StoreHit): StoreStub => ({ kind: 'store', appid: h.appid, name: h.name, headerImage: h.image, tags: h.tags });

function originOf(e: FeedEntry): SimilarOrigin {
  return 'kind' in e ? { appid: e.appid, tags: e.tags, genres: [] } : { appid: e.appid, tags: e.tags, genres: e.genres };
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
  const [remote, setRemote] = useState<{ key: string; entries: FeedEntry[] } | null>(null);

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
    const run = async (): Promise<FeedEntry[]> => {
      if (params.mode === 'game') {
        const live = await fetchLiveGame(params.appid, settings.region, lang, { signal: ctrl.signal });
        if (!live) return [];
        return [{ kind: 'store', appid: params.appid, name: live.game.name, headerImage: live.game.headerImage, tags: live.game.tags }];
      }
      const hits = await searchStore(params.q, settings.region, lang, { signal: ctrl.signal });
      const inCatalog = new Set(data.catalog.games.map((g) => g.appid));
      const room = Math.max(0, QUERY_LIMIT - (local?.length ?? 0));
      return hits.filter((h) => !inCatalog.has(h.appid)).slice(0, room).map(stubOfHit);
    };
    run().catch((): FeedEntry[] => []).then((entries) => { if (!ctrl.signal.aborted) setRemote({ key, entries }); });
    return () => ctrl.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, needsStore, settings.region, settings.language]);

  const fetched = needsStore && remote?.key === key ? remote.entries : null;
  const ready = !needsStore || fetched !== null;
  const leading = useMemo<FeedEntry[]>(() => [...(local ?? []), ...(fetched ?? [])], [local, fetched]);
  const origins = useMemo(() => leading.slice(0, MAX_ORIGINS).map(originOf), [leading]);
  return { leading, origins, ready };
}
