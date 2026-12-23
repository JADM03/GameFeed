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
import { fetchAppDetails, normalizeGame, parseSteamDate, type GameDetails, type SteamAppData } from './steam/details.js';
import { fetchRegionPrices, fetchSaleEndDates } from './steam/prices.js';
import { ADULT_TAG_NAMES, classifyQuality, hasAdultTags, isAdult } from './filters.js';
import { fetchItemTags, fetchTagNames, TAG_BATCH, type ItemReviews } from './steam/tags.js';
import { mergeHistory, type PriceHistory } from './history.js';

const DAY_MS = 86_400_000;
const CACHE_PRUNE_DAYS = 30;
const HOUR_MS = 3_600_000;
// A full price refresh is due when the last one is at least this old, whatever the hour.
const FULL_REFRESH_MAX_AGE_HOURS = 20;
// A run that has used this long before prices starts them partially, so the job stays inside its time limit.
const FULL_REFRESH_MAX_ELAPSED_MS = 70 * 60_000;
const GROUPS: GameGroup[] = ['new', 'sale', 'upcoming', 'popular'];

export interface CachedDetails {
  fetchedAt: string;
  data: SteamAppData | null;
}

export interface CachedTags {
  fetchedAt: string;
  tags: string[];
  /** null: Steam gave none. Absent: cached before reviews were kept, so it is asked again. */
  reviews?: ItemReviews | null;
  deck?: 1 | 2 | 3;
}

export interface IngestState {
  detailsCache: Record<string, CachedDetails>;
  tagsCache: Record<string, CachedTags>;
  history: Record<string, PriceHistory>;
  previousPrices: Record<string, RegionPrices>;
  /** appid -> likes from the previously published catalog; the fallback when counts cannot be read. */
  previousLikes: Record<string, number>;
  /** When the previous catalog's counts were read; reused with previousLikes so the app keeps comparing right. */
  previousLikesAt?: string;
  /** appid -> comments from the previously published catalog; the fallback when counts cannot be read. */
  previousComments: Record<string, number>;
  /** When every paid game last got a fresh price; absent before the first recorded full refresh. */
  lastFullPriceRefreshAt?: string;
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

// A cached "coming soon" game stops being reliable on its release day: Steam already has its new state and price.
function releasedSinceCached(data: SteamAppData | null, now: Date): boolean {
  if (!data?.release_date.coming_soon) return false;
  const date = parseSteamDate(data.release_date.date);
  return date !== null && date <= now.toISOString().slice(0, 10);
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

// Refreshes the cached tags, reviews and Deck rating that are missing or expired.
// Any failure leaves the affected games with their stale cache entry, or none.
async function refreshTags(
  http: HttpClient,
  appids: number[],
  cache: Record<string, CachedTags>,
  cfg: IngestConfig,
  now: Date,
): Promise<void> {
  const key = process.env.STEAM_API_KEY || undefined;
  const stale = appids.filter((id) => {
    const c = cache[String(id)];
    return !c || c.reviews === undefined || ageDays(c.fetchedAt, now) >= cfg.detailsTtlDays;
  });
  if (stale.length > 0) {
    try {
      const names = await fetchTagNames(http, cfg.lang, key);
      if (Object.keys(names).length === 0) throw new Error('empty tag list');
      for (let i = 0; i < stale.length; i += TAG_BATCH) {
        const chunk = stale.slice(i, i + TAG_BATCH);
        try {
          const items = await fetchItemTags(http, chunk, key);
          for (const appid of chunk) {
            const item = items[appid];
            if (!item) continue; // not confirmed: keep any stale entry
            const tags = item.tagids.flatMap((id) => (names[id] ? [names[id]] : []));
            cache[String(appid)] = {
              fetchedAt: now.toISOString(), tags, reviews: item.reviews,
              ...(item.deck !== undefined ? { deck: item.deck } : {}),
            };
          }
        } catch (err) {
          console.warn(`tags batch of ${chunk.length} failed; keeping cached tags: ${errMsg(err)}`);
        }
      }
    } catch (err) {
      console.warn(`tags phase failed; using cached tags where available: ${errMsg(err)}`);
    }
  }
}

// The game with what the tags request says about it. Steam leaves the review count out of the details of many
// games, so the one that comes with the tags wins when there is one.
function withItemData(details: GameDetails, cached: CachedTags | undefined): GameDetails {
  const { reviews, deck } = cached ?? {};
  return {
    ...details,
    tags: cached?.tags ?? [],
    ...(reviews ? { reviewCount: reviews.count, positive: reviews.positive } : {}),
    ...(deck !== undefined ? { deck } : {}),
  };
}

// Phase timing uses its own timer so the injectable details clock is untouched.
function logPhase(name: string, startedAt: number): void {
  console.log(`${name}: ${((performance.now() - startedAt) / 1000).toFixed(1)}s`);
}

// Which paid games need a fresh price in one region. Everything is refreshed
// on the first run of the day or when the region has no previous file;
// otherwise only sale/new games, games on sale before, and games never priced.
function idsToRefresh(
  games: CatalogGame[],
  previous: RegionPrices | undefined,
  full: boolean,
): number[] {
  const paid = games.filter((g) => !g.isFree);
  if (full || !previous) return paid.map((g) => g.appid);
  return paid
    .filter((g) => {
      if (g.groups.includes('sale') || g.groups.includes('new')) return true;
      const old = previous.prices[String(g.appid)];
      return !old || old.discountPercent > 0 || old.final < old.initial;
    })
    .map((g) => g.appid);
}

export interface IngestOptions {
  /** Reads the like counts (appid -> likes). Absent: games keep their previous likes. */
  likeCounts?: () => Promise<Record<string, number>>;
  /** Reads the comment counts (appid -> comments). Absent: games keep their previous comments. */
  commentCounts?: () => Promise<Record<string, number>>;
}

// Fills game.likes from the fresh counts, else the previous catalog, else 0. Returns the instant the counts in use
// were read (ISO) so the app knows which likes they include: this run's read, else the previous catalog's (its
// counts are the ones reused), else undefined.
async function applyLikes(
  games: CatalogGame[],
  previous: Record<string, number>,
  previousAt: string | undefined,
  load: IngestOptions['likeCounts'],
  readAt: () => string,
): Promise<string | undefined> {
  let counts: Record<string, number> | null = null;
  let likesAt: string | undefined;
  if (load) {
    try {
      likesAt = readAt();
      counts = await load();
      console.log(`like counts read: ${Object.keys(counts).length}`);
    } catch (err) {
      console.warn(`like counts failed; keeping previous likes: ${errMsg(err)}`);
    }
  }
  for (const g of games) {
    const key = String(g.appid);
    g.likes = counts ? (counts[key] ?? 0) : (previous[key] ?? 0);
  }
  return counts ? likesAt : previousAt;
}

// Fills game.comments from the fresh counts, else the previous catalog, else 0.
async function applyComments(
  games: CatalogGame[],
  previous: Record<string, number>,
  load: IngestOptions['commentCounts'],
): Promise<void> {
  let counts: Record<string, number> | null = null;
  if (load) {
    try {
      counts = await load();
      console.log(`comment counts read: ${Object.keys(counts).length}`);
    } catch (err) {
      console.warn(`comment counts failed; keeping previous comments: ${errMsg(err)}`);
    }
  }
  for (const g of games) {
    const key = String(g.appid);
    g.comments = counts ? (counts[key] ?? 0) : (previous[key] ?? 0);
  }
}

export async function runIngest(
  http: HttpClient,
  state: IngestState,
  cfg: IngestConfig,
  now: Date,
  clock: () => number = Date.now,
  options: IngestOptions = {},
): Promise<IngestResult> {
  const nowIso = now.toISOString();
  const runStart = clock();

  // 1. discovery
  let phaseStart = performance.now();
  const lists = {} as Record<GameGroup, number[]>;
  for (const g of GROUPS) lists[g] = await discoverAppIds(http, g, cfg.pool[g]);
  const selected = interleave(lists, cfg.maxCatalog);
  logPhase('discovery', phaseStart);
  phaseStart = performance.now();

  // 2-3. details, filters, normalization
  const detailsCache: Record<string, CachedDetails> = { ...state.detailsCache };
  const candidates: { details: GameDetails; groups: GameGroup[] }[] = [];
  const start = runStart; // the details deadline counts from the start of the run
  const deadlineMs = cfg.detailsDeadlineMinutes * 60_000;
  let consecutiveFailures = 0;
  let stopFetching = false;
  let skipped = 0;
  for (const [appid, groups] of selected) {
    try {
      const key = String(appid);
      const cached = detailsCache[key];
      let data: SteamAppData | null;
      const fresh = cached && ageDays(cached.fetchedAt, now) < cfg.detailsTtlDays && !releasedSinceCached(cached.data, now);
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
      candidates.push({ details, groups });
    } catch (err) {
      console.warn(`skipping app ${appid}: ${errMsg(err)}`);
    }
  }

  if (skipped > 0) console.warn(`${skipped} uncached apps skipped this run`);

  logPhase('details', phaseStart);

  // 4. community tags, reviews and Deck rating; the reviews decide which games get in
  const tagsCache: Record<string, CachedTags> = { ...state.tagsCache };
  phaseStart = performance.now();
  await refreshTags(http, candidates.map((c) => c.details.appid), tagsCache, cfg, now);
  let games: CatalogGame[] = [];
  for (const { details: raw, groups } of candidates) {
    const details = withItemData(raw, tagsCache[String(raw.appid)]);
    const quality = classifyQuality(details, groups, now, cfg);
    if (quality) games.push({ ...details, groups, quality, likes: 0, comments: 0 });
  }
  // 4b. safeguard
  if (games.length < cfg.minCatalog) throw new CatalogTooSmallError(games.length);
  const listed = games.length;
  games = games.filter((g) => !hasAdultTags(g.tags, ADULT_TAG_NAMES));
  console.log(`left out by their tags: ${listed - games.length}`);
  logPhase('tags', phaseStart);

  // 4c. like counts from Firestore (public collection, read through REST)
  const likesAt = await applyLikes(games, state.previousLikes, state.previousLikesAt, options.likeCounts,
    () => new Date(now.getTime() + clock() - runStart).toISOString());
  await applyComments(games, state.previousComments, options.commentCounts);

  // 5. prices per region
  phaseStart = performance.now();
  const utcHour = now.getUTCHours();
  // The early-hours window stays the normal trigger; the age rule catches a window that was missed (a failed or
  // skipped run). A run that is already long falls back to a partial refresh and tries again next time.
  const last = state.lastFullPriceRefreshAt;
  const due =
    (utcHour >= cfg.fullPriceRefreshUtcHour && utcHour < cfg.fullPriceRefreshUtcHour + 6) ||
    (last !== undefined && now.getTime() - Date.parse(last) >= FULL_REFRESH_MAX_AGE_HOURS * HOUR_MS);
  const tooLate = clock() - runStart > FULL_REFRESH_MAX_ELAPSED_MS;
  if (due && tooLate) console.warn('run already long; prices refresh partially this time');
  const fullRefresh = due && !tooLate;
  const paidIds = new Set(games.filter((g) => !g.isFree).map((g) => String(g.appid)));
  const prices: Record<string, RegionPrices> = {};
  const history: Record<string, PriceHistory> = { ...state.history };
  for (const cc of cfg.regions) {
    const previous = state.previousPrices[cc];
    let fresh: RegionPrices | null = null;
    try {
      const ids = idsToRefresh(games, previous, fullRefresh);
      const fetched =
        ids.length === 0 && previous
          ? { currency: previous.currency, prices: {} as Record<string, PriceEntry> }
          : await fetchRegionPrices(http, ids, cc, cfg.priceBatch);
      if (fetched.currency !== null) {
        let ends: Record<string, string> = {};
        try {
          // Nothing refreshed: the reused entries keep their end dates.
          if (ids.length > 0) ends = await fetchSaleEndDates(http, cc);
        } catch (err) {
          console.warn(`sale end dates for ${cc} failed: ${errMsg(err)}`);
        }
        const merged: Record<string, PriceEntry> = {};
        if (previous) {
          const refreshed = new Set(ids.map(String));
          for (const [id, entry] of Object.entries(previous.prices)) {
            if (paidIds.has(id) && !refreshed.has(id)) merged[id] = entry;
          }
        }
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

  logPhase('prices', phaseStart);

  // 6. prune old cache entries no longer in the catalog
  const inCatalog = new Set(games.map((g) => String(g.appid)));
  for (const [key, entry] of Object.entries(detailsCache)) {
    if (!inCatalog.has(key) && ageDays(entry.fetchedAt, now) > CACHE_PRUNE_DAYS) {
      delete detailsCache[key];
    }
  }

  for (const [key, entry] of Object.entries(tagsCache)) {
    if (!inCatalog.has(key) && ageDays(entry.fetchedAt, now) > CACHE_PRUNE_DAYS) {
      delete tagsCache[key];
    }
  }

  const previousLikes: Record<string, number> = {};
  for (const g of games) previousLikes[String(g.appid)] = g.likes;
  const previousComments: Record<string, number> = {};
  for (const g of games) previousComments[String(g.appid)] = g.comments;

  return {
    catalog: { version: 1, generatedAt: nowIso, ...(likesAt !== undefined ? { likesAt } : {}), games },
    prices,
    state: {
      detailsCache, tagsCache, history, previousPrices: prices, previousLikes, previousComments,
      ...(likesAt !== undefined ? { previousLikesAt: likesAt } : {}),
      ...(fullRefresh ? { lastFullPriceRefreshAt: nowIso } : last !== undefined ? { lastFullPriceRefreshAt: last } : {}),
    },
  };
}
