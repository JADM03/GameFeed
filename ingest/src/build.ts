import type {
  Catalog,
  CatalogGame,
  GameGroup,
  PriceEntry,
  RegionPrices,
} from '../../shared/catalog.js';
import type { IngestConfig } from './config.js';
import { errMsg } from './errors.js';
import type { HttpClient } from './http.js';
import { discoverAppIds } from './steam/search.js';
import { fetchAppDetails, normalizeGame, parseSteamDate, type GameDetails, type SteamAppData } from './steam/details.js';
import { fetchRegionPrices, fetchSaleEndDates } from './steam/prices.js';
import { ADULT_TAG_NAMES, classifyQuality, hasAdultTags, isAdult } from './filters.js';
import { fetchItemTags, fetchTagNames, TAG_BATCH } from './steam/tags.js';
import { extrasOf, type DeckRating, type ItemReviews } from '../../shared/steam.js';
import { mergeHistory, type PriceHistory } from './history.js';

const DAY_MS = 86_400_000;
const CACHE_PRUNE_DAYS = 30;
const HOUR_MS = 3_600_000;
// A full price refresh is due when the last one is at least this old, whatever the hour.
const FULL_REFRESH_MAX_AGE_HOURS = 20;
// A run that has used this long before prices starts them partially, so the job stays inside its time limit.
const FULL_REFRESH_MAX_ELAPSED_MS = 70 * 60_000;
const GROUPS: GameGroup[] = ['new', 'sale', 'upcoming', 'popular'];

interface CachedDetails {
  fetchedAt: string;
  data: SteamAppData | null;
}

interface CachedTags {
  fetchedAt: string;
  tags: string[];
  /** null: Steam gave none. Absent: cached before reviews were kept, so it is asked again. */
  reviews?: ItemReviews | null;
  deck?: DeckRating;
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

// The game with what the tags request says about it.
function withItemData(details: GameDetails, cached: CachedTags | undefined): GameDetails {
  return { ...details, tags: cached?.tags ?? [], ...extrasOf(cached?.reviews, cached?.deck) };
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

interface IngestOptions {
  /** Reads the like counts (appid -> likes). Absent: games keep their previous likes. */
  likeCounts?: () => Promise<Record<string, number>>;
  /** Reads the comment counts (appid -> comments). Absent: games keep their previous comments. */
  commentCounts?: () => Promise<Record<string, number>>;
}

// Fills each game's counter from a fresh read, else from the previous catalog, else 0. Says whether the read worked.
async function applyCounts(
  games: CatalogGame[],
  field: 'likes' | 'comments',
  previous: Record<string, number>,
  load: (() => Promise<Record<string, number>>) | undefined,
): Promise<boolean> {
  let fresh: Record<string, number> | null = null;
  if (load) {
    try {
      fresh = await load();
      console.log(`${field} read: ${Object.keys(fresh).length}`);
    } catch (err) {
      console.warn(`${field} failed; keeping the previous ones: ${errMsg(err)}`);
    }
  }
  const counts = fresh ?? previous;
  for (const g of games) g[field] = counts[String(g.appid)] ?? 0;
  return fresh !== null;
}

const countsOf = (games: CatalogGame[], field: 'likes' | 'comments'): Record<string, number> =>
  Object.fromEntries(games.map((g) => [String(g.appid), g[field]]));

interface Candidate {
  details: GameDetails;
  groups: GameGroup[];
}

// Reads the store page of every selected game, from the cache while it is fresh. Pages that are not a game for the
// catalog are left out. Past `deadline`, or after too many failures in a row, only cached pages are used.
async function collectDetails(
  http: HttpClient,
  selected: Map<number, GameGroup[]>,
  cache: Record<string, CachedDetails>,
  cfg: IngestConfig,
  now: Date,
  clock: () => number,
  deadline: number,
): Promise<Candidate[]> {
  const candidates: Candidate[] = [];
  let consecutiveFailures = 0;
  let stopFetching = false;
  let skipped = 0;

  // The page's data; undefined when it has to wait for the next run.
  async function dataOf(appid: number): Promise<SteamAppData | null | undefined> {
    const key = String(appid);
    const cached = cache[key];
    const fresh = cached && ageDays(cached.fetchedAt, now) < cfg.detailsTtlDays && !releasedSinceCached(cached.data, now);
    if (fresh) return cached.data;
    if (!stopFetching && clock() > deadline) {
      stopFetching = true;
      console.warn(`details deadline of ${cfg.detailsDeadlineMinutes} min reached; remaining uncached apps wait for the next run`);
    }
    // A stale entry still beats dropping a known game.
    if (stopFetching) return cached?.data;
    try {
      const data = await fetchAppDetails(http, appid);
      consecutiveFailures = 0;
      cache[key] = { fetchedAt: now.toISOString(), data };
      return data;
    } catch (err) {
      consecutiveFailures++;
      if (consecutiveFailures >= cfg.maxConsecutiveDetailFailures) {
        stopFetching = true;
        console.warn(`${consecutiveFailures} consecutive details failures; skipping remaining uncached apps this run`);
      }
      if (!cached) throw err;
      console.warn(`using stale details for app ${appid}: ${errMsg(err)}`);
      return cached.data;
    }
  }

  for (const [appid, groups] of selected) {
    try {
      const data = await dataOf(appid);
      if (data === undefined) {
        skipped++;
        continue;
      }
      if (!data || isAdult(data, cfg.adultDescriptorIds)) continue;
      const details = normalizeGame(data);
      if (details) candidates.push({ details, groups });
    } catch (err) {
      console.warn(`skipping app ${appid}: ${errMsg(err)}`);
    }
  }
  if (skipped > 0) console.warn(`${skipped} uncached apps skipped this run`);
  return candidates;
}

// Which candidates get into the catalog, by their reviews and their tags. Throws when too few would be left.
function selectGames(
  candidates: Candidate[],
  tags: Record<string, CachedTags>,
  cfg: IngestConfig,
  now: Date,
): CatalogGame[] {
  const listed: CatalogGame[] = [];
  for (const { details: raw, groups } of candidates) {
    const details = withItemData(raw, tags[String(raw.appid)]);
    const quality = classifyQuality(details, groups, now, cfg);
    if (quality) listed.push({ ...details, groups, quality, likes: 0, comments: 0 });
  }
  if (listed.length < cfg.minCatalog) throw new CatalogTooSmallError(listed.length);
  const games = listed.filter((g) => !hasAdultTags(g.tags, ADULT_TAG_NAMES));
  console.log(`left out by their tags: ${listed.length - games.length}`);
  return games;
}

// The early-hours window is the normal trigger of a full price refresh; the age rule catches a window that was missed
// (a failed or skipped run). A run that is already long falls back to a partial refresh and tries again next time.
function isFullRefresh(last: string | undefined, cfg: IngestConfig, now: Date, elapsedMs: number): boolean {
  const utcHour = now.getUTCHours();
  const due =
    (utcHour >= cfg.fullPriceRefreshUtcHour && utcHour < cfg.fullPriceRefreshUtcHour + 6) ||
    (last !== undefined && now.getTime() - Date.parse(last) >= FULL_REFRESH_MAX_AGE_HOURS * HOUR_MS);
  const tooLate = elapsedMs > FULL_REFRESH_MAX_ELAPSED_MS;
  if (due && tooLate) console.warn('run already long; prices refresh partially this time');
  return due && !tooLate;
}

// One region's prices: the refreshed ones over the previous ones that still belong. null when Steam gave no currency.
async function refreshRegion(
  http: HttpClient,
  games: CatalogGame[],
  cc: string,
  previous: RegionPrices | undefined,
  full: boolean,
  cfg: IngestConfig,
  nowIso: string,
): Promise<RegionPrices | null> {
  const ids = idsToRefresh(games, previous, full);
  const fetched =
    ids.length === 0 && previous
      ? { currency: previous.currency, prices: {} as Record<string, PriceEntry> }
      : await fetchRegionPrices(http, ids, cc, cfg.priceBatch);
  if (fetched.currency === null) return null;

  let ends: Record<string, string> = {};
  try {
    // Nothing refreshed: the reused entries keep their end dates.
    if (ids.length > 0) ends = await fetchSaleEndDates(http, cc);
  } catch (err) {
    console.warn(`sale end dates for ${cc} failed: ${errMsg(err)}`);
  }

  const prices: Record<string, PriceEntry> = {};
  if (previous) {
    const paid = new Set(games.filter((g) => !g.isFree).map((g) => String(g.appid)));
    const refreshed = new Set(ids.map(String));
    for (const [id, entry] of Object.entries(previous.prices)) {
      if (paid.has(id) && !refreshed.has(id)) prices[id] = entry;
    }
  }
  for (const [id, entry] of Object.entries(fetched.prices)) {
    const end = ends[id];
    prices[id] = end ? { ...entry, saleEndsAt: end } : entry;
  }
  return { version: 1, region: cc, currency: fetched.currency, generatedAt: nowIso, prices };
}

// Drops the old entries of games that are no longer in the catalog.
function pruneCache(cache: Record<string, { fetchedAt: string }>, games: CatalogGame[], now: Date): void {
  const inCatalog = new Set(games.map((g) => String(g.appid)));
  for (const [key, entry] of Object.entries(cache)) {
    if (!inCatalog.has(key) && ageDays(entry.fetchedAt, now) > CACHE_PRUNE_DAYS) delete cache[key];
  }
}

/** One run: finds the games, reads their pages, tags, counters and prices, and returns what has to be published. */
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

  let phaseStart = performance.now();
  const lists = {} as Record<GameGroup, number[]>;
  for (const g of GROUPS) lists[g] = await discoverAppIds(http, g, cfg.pool[g]);
  const selected = interleave(lists, cfg.maxCatalog);
  logPhase('discovery', phaseStart);

  phaseStart = performance.now();
  const detailsCache: Record<string, CachedDetails> = { ...state.detailsCache };
  const deadline = runStart + cfg.detailsDeadlineMinutes * 60_000;
  const candidates = await collectDetails(http, selected, detailsCache, cfg, now, clock, deadline);
  logPhase('details', phaseStart);

  phaseStart = performance.now();
  const tagsCache: Record<string, CachedTags> = { ...state.tagsCache };
  await refreshTags(http, candidates.map((c) => c.details.appid), tagsCache, cfg, now);
  const games = selectGames(candidates, tagsCache, cfg, now);
  logPhase('tags', phaseStart);

  // The app compares its own likes with the instant the counts in use were read: this run's, or the previous catalog's.
  const readAt = new Date(now.getTime() + clock() - runStart).toISOString();
  const likesRead = await applyCounts(games, 'likes', state.previousLikes, options.likeCounts);
  const likesAt = likesRead ? readAt : state.previousLikesAt;
  await applyCounts(games, 'comments', state.previousComments, options.commentCounts);

  phaseStart = performance.now();
  const lastFull = state.lastFullPriceRefreshAt;
  const full = isFullRefresh(lastFull, cfg, now, clock() - runStart);
  const prices: Record<string, RegionPrices> = {};
  const history: Record<string, PriceHistory> = { ...state.history };
  for (const cc of cfg.regions) {
    const previous = state.previousPrices[cc];
    let fresh: RegionPrices | null = null;
    try {
      fresh = await refreshRegion(http, games, cc, previous, full, cfg, nowIso);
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

  pruneCache(detailsCache, games, now);
  pruneCache(tagsCache, games, now);

  const lastFullPriceRefreshAt = full ? nowIso : lastFull;
  return {
    catalog: { version: 1, generatedAt: nowIso, ...(likesAt !== undefined ? { likesAt } : {}), games },
    prices,
    state: {
      detailsCache, tagsCache, history, previousPrices: prices,
      previousLikes: countsOf(games, 'likes'),
      previousComments: countsOf(games, 'comments'),
      ...(likesAt !== undefined ? { previousLikesAt: likesAt } : {}),
      ...(lastFullPriceRefreshAt !== undefined ? { lastFullPriceRefreshAt } : {}),
    },
  };
}
