import type { Catalog, CatalogGame, RegionPrices } from '@shared/catalog';
import type { RegionCode } from '@shared/regions';
import { DATA_BASE_URL } from '../config';

export interface KeyValueStore {
  getItem(k: string): Promise<string | null>;
  setItem(k: string, v: string): Promise<void>;
  removeItem(k: string): Promise<void>;
}
export interface CatalogData { catalog: Catalog; prices: RegionPrices; region: RegionCode; fromCache: boolean }
export class CatalogFormatError extends Error {}

/** A request (response and body) that takes longer than this is aborted and treated as a failure. */
export const FETCH_TIMEOUT_MS = 20_000;

const CATALOG_KEY = 'catalog:v1';
const pricesKey = (region: RegionCode) => `prices:v1:${region}`;

function isCatalog(v: unknown): v is Catalog {
  const c = v as Catalog | null;
  return !!c && typeof c === 'object' && c.version === 1 && Array.isArray(c.games);
}
function isPrices(v: unknown): v is RegionPrices {
  const p = v as RegionPrices | null;
  return !!p && typeof p === 'object' && p.version === 1 && typeof p.currency === 'string'
    && !!p.prices && typeof p.prices === 'object' && !Array.isArray(p.prices);
}

/**
 * Catalogs published before tags, likes or comments existed lack them: every game gets an empty tag list
 * and 0 likes and comments so nothing downstream breaks.
 */
function withTags(catalog: Catalog): Catalog {
  const complete = (g: CatalogGame) => Array.isArray(g.tags) && typeof g.likes === 'number'
    && typeof g.comments === 'number';
  if (catalog.games.every(complete)) return catalog;
  return {
    ...catalog,
    games: catalog.games.map((g) => (complete(g) ? g : {
      ...g,
      tags: Array.isArray(g.tags) ? g.tags : [],
      likes: typeof g.likes === 'number' ? g.likes : 0,
      comments: typeof g.comments === 'number' ? g.comments : 0,
    })),
  };
}

async function readJson(store: KeyValueStore, key: string): Promise<unknown> {
  const raw = await store.getItem(key);
  if (raw === null) return undefined;
  try { return JSON.parse(raw); } catch { return null; }
}

async function discard(store: KeyValueStore, regions: RegionCode[]): Promise<void> {
  await Promise.all([CATALOG_KEY, ...regions.map(pricesKey)].map((k) => store.removeItem(k)));
}

export async function loadCached(store: KeyValueStore, region: RegionCode): Promise<CatalogData | null> {
  const regions: RegionCode[] = region === 'us' ? ['us'] : [region, 'us'];
  const catalog = await readJson(store, CATALOG_KEY);
  if (catalog === undefined) return null;
  if (!isCatalog(catalog)) { await discard(store, regions); return null; }
  for (const r of regions) {
    const prices = await readJson(store, pricesKey(r));
    if (prices === undefined) continue;
    if (!isPrices(prices)) { await discard(store, regions); return null; }
    return { catalog: withTags(catalog), prices, region: r, fromCache: true };
  }
  return null;
}

interface JsonResponse { ok: boolean; status: number; body: unknown }

/** GETs a JSON file; aborts the request and rejects if it has not fully arrived within `timeoutMs`. */
async function getJson(fetchFn: typeof fetch, url: string, timeoutMs: number): Promise<JsonResponse> {
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      controller.abort();
      reject(new Error(`${url}: timed out after ${timeoutMs} ms`));
    }, timeoutMs);
  });
  const request = (async (): Promise<JsonResponse> => {
    const res = await fetchFn(url, { signal: controller.signal });
    return { ok: res.ok, status: res.status, body: res.ok ? await res.json() : undefined };
  })();
  try {
    return await Promise.race([request, timeout]);
  } finally {
    clearTimeout(timer);
  }
}

export async function fetchFresh(
  fetchFn: typeof fetch, store: KeyValueStore, region: RegionCode, baseUrl: string = DATA_BASE_URL,
  timeoutMs: number = FETCH_TIMEOUT_MS,
): Promise<CatalogData> {
  const catalogRes = await getJson(fetchFn, `${baseUrl}/catalog.json`, timeoutMs);
  if (!catalogRes.ok) throw new Error(`catalog.json: HTTP ${catalogRes.status}`);
  const catalog = catalogRes.body;
  if (!isCatalog(catalog)) throw new CatalogFormatError('Unsupported catalog format');

  let actual = region;
  let pricesRes = await getJson(fetchFn, `${baseUrl}/prices/${region}.json`, timeoutMs);
  if (!pricesRes.ok && region !== 'us') {
    actual = 'us';
    pricesRes = await getJson(fetchFn, `${baseUrl}/prices/us.json`, timeoutMs);
  }
  if (!pricesRes.ok) throw new Error(`prices/${actual}.json: HTTP ${pricesRes.status}`);
  const prices = pricesRes.body;
  if (!isPrices(prices)) throw new CatalogFormatError('Unsupported prices format');

  try {
    await store.setItem(CATALOG_KEY, JSON.stringify(catalog));
    await store.setItem(pricesKey(actual), JSON.stringify(prices));
  } catch {
    // Caching is best-effort; never leave a mismatched catalog/prices pair behind.
    await Promise.all([CATALOG_KEY, pricesKey(actual)].map((k) => store.removeItem(k).catch(() => {})));
  }
  return { catalog: withTags(catalog), prices, region: actual, fromCache: false };
}
