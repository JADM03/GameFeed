import type {
  Catalog,
  CatalogGame,
  GameGroup,
  PriceEntry,
  RegionPrices,
} from '../../shared/catalog.js';
import type { IngestConfig } from './config.js';
import type { HttpClient } from './http.js';
import { discoverAppIds } from './steam/search.js';
import { fetchAppDetails, normalizeGame, type SteamAppData } from './steam/details.js';
import { fetchRegionPrices, fetchSaleEndDates } from './steam/prices.js';
import { isAdult, classifyQuality } from './filters.js';
import { mergeHistory, type PriceHistory } from './history.js';

const DAY_MS = 86_400_000;
const CACHE_PRUNE_DAYS = 30;
const GROUPS: GameGroup[] = ['new', 'sale', 'upcoming', 'popular'];

export interface CachedDetails {
  fetchedAt: string;
  data: SteamAppData | null;
}

export interface IngestState {
  detailsCache: Record<string, CachedDetails>;
  history: Record<string, PriceHistory>;
  previousPrices: Record<string, RegionPrices>;
}

export interface IngestResult {
  catalog: Catalog;
  prices: Record<string, RegionPrices>;
  state: IngestState;
}

export class CatalogTooSmallError extends Error {
  constructor(public count: number) {
    super(`Catalog too small: ${count} games`);
    this.name = 'CatalogTooSmallError';
  }
}

function errMsg(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

function ageDays(iso: string, now: Date): number {
  return (now.getTime() - Date.parse(iso)) / DAY_MS;
}

// Merges the per-group id lists, interleaving groups, and records each id's groups.
function interleave(lists: Record<GameGroup, number[]>, max: number): Map<number, GameGroup[]> {
  const groupsOf = new Map<number, GameGroup[]>();
  for (const g of GROUPS) {
    for (const id of lists[g]) {
      const cur = groupsOf.get(id);
      if (cur) cur.push(g);
      else groupsOf.set(id, [g]);
    }
  }
  const order: number[] = [];
  const seen = new Set<number>();
  const longest = Math.max(...GROUPS.map((g) => lists[g].length));
  for (let i = 0; i < longest && order.length < max; i++) {
    for (const g of GROUPS) {
      const id = lists[g][i];
      if (id === undefined || seen.has(id)) continue;
      seen.add(id);
      order.push(id);
      if (order.length >= max) break;
    }
  }
  const result = new Map<number, GameGroup[]>();
  for (const id of order) result.set(id, groupsOf.get(id)!);
  return result;
}

export async function runIngest(
  http: HttpClient,
  state: IngestState,
  cfg: IngestConfig,
  now: Date,
  clock: () => number = Date.now,
): Promise<IngestResult> {
  const nowIso = now.toISOString();

  // 1. discovery
  const lists = {} as Record<GameGroup, number[]>;
  for (const g of GROUPS) lists[g] = await discoverAppIds(http, g, cfg.pool[g]);
  const selected = interleave(lists, cfg.maxCatalog);

  // 2-3. details, filters, normalization
  const detailsCache: Record<string, CachedDetails> = { ...state.detailsCache };
  const games: CatalogGame[] = [];
  const start = clock();
  const deadlineMs = cfg.detailsDeadlineMinutes * 60_000;
  let consecutiveFailures = 0;
  let stopFetching = false;
  let skipped = 0;
  for (const [appid, groups] of selected) {
    try {
      const key = String(appid);
      const cached = detailsCache[key];
      let data: SteamAppData | null;
      const fresh = cached && ageDays(cached.fetchedAt, now) < cfg.detailsTtlDays;
      if (fresh) {
        data = cached.data;
      } else {
        if (!stopFetching && clock() - start > deadlineMs) {
          stopFetching = true;
          console.warn(`details deadline of ${cfg.detailsDeadlineMinutes} min reached; remaining uncached apps wait for the next run`);
        }
        if (stopFetching) {
          // A stale entry still beats dropping a known game.
          if (!cached) {
            skipped++;
            continue;
          }
          data = cached.data;
        } else {
          try {
            data = await fetchAppDetails(http, appid);
            consecutiveFailures = 0;
            detailsCache[key] = { fetchedAt: nowIso, data };
          } catch (err) {
            consecutiveFailures++;
            if (consecutiveFailures >= cfg.maxConsecutiveDetailFailures) {
              stopFetching = true;
              console.warn(`${consecutiveFailures} consecutive details failures; skipping remaining uncached apps this run`);
            }
            if (!cached) throw err;
            console.warn(`using stale details for app ${appid}: ${errMsg(err)}`);
            data = cached.data;
          }
        }
      }
      if (!data || isAdult(data, cfg.adultDescriptorIds)) continue;
      const details = normalizeGame(data);
      if (!details) continue;
      const quality = classifyQuality(details, groups, now, cfg);
      if (!quality) continue;
      games.push({ ...details, groups, quality });
    } catch (err) {
      console.warn(`skipping app ${appid}: ${errMsg(err)}`);
    }
  }

  if (skipped > 0) console.warn(`${skipped} uncached apps skipped this run`);

  // 4. safeguard
  if (games.length < cfg.minCatalog) throw new CatalogTooSmallError(games.length);

  // 5. prices per region
  const paidIds = games.filter((g) => !g.isFree).map((g) => g.appid);
  const prices: Record<string, RegionPrices> = {};
  const history: Record<string, PriceHistory> = { ...state.history };
  for (const cc of cfg.regions) {
    const previous = state.previousPrices[cc];
    let fresh: RegionPrices | null = null;
    try {
      const fetched = await fetchRegionPrices(http, paidIds, cc, cfg.priceBatch);
      if (fetched.currency !== null) {
        let ends: Record<string, string> = {};
        try {
          ends = await fetchSaleEndDates(http, cc);
        } catch (err) {
          console.warn(`sale end dates for ${cc} failed: ${errMsg(err)}`);
        }
        const merged: Record<string, PriceEntry> = {};
        for (const [id, entry] of Object.entries(fetched.prices)) {
          const end = ends[id];
          merged[id] = end ? { ...entry, saleEndsAt: end } : entry;
        }
        fresh = {
          version: 1,
          region: cc,
          currency: fetched.currency,
          generatedAt: nowIso,
          prices: merged,
        };
      }
    } catch (err) {
      console.warn(`region ${cc} failed: ${errMsg(err)}`);
    }
    if (fresh) {
      prices[cc] = fresh;
      history[cc] = mergeHistory(state.history[cc] ?? {}, fresh.prices, nowIso);
    } else if (previous) {
      prices[cc] = previous;
    }
  }

  // 6. prune old cache entries no longer in the catalog
  const inCatalog = new Set(games.map((g) => String(g.appid)));
  for (const [key, entry] of Object.entries(detailsCache)) {
    if (!inCatalog.has(key) && ageDays(entry.fetchedAt, now) > CACHE_PRUNE_DAYS) {
      delete detailsCache[key];
    }
  }

  return {
    catalog: { version: 1, generatedAt: nowIso, games },
    prices,
    state: { detailsCache, history, previousPrices: prices },
  };
}
