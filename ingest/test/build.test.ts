import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import type { HttpClient } from '../src/http.js';
import { HttpError } from '../src/http.js';
import type { IngestConfig } from '../src/config.js';
import type { RegionPrices } from '../../shared/catalog.js';
import { searchUrl } from '../src/steam/search.js';
import { detailsUrl, type SteamAppData } from '../src/steam/details.js';
import { itemsUrl, tagListUrl } from '../src/steam/tags.js';
import { pricesUrl } from '../src/steam/prices.js';
import { runIngest, CatalogTooSmallError, type IngestState } from '../src/build.js';

const NOW = new Date('2026-12-01T00:00:00Z');

const cfg: IngestConfig = {
  regions: ['us', 'gb'],
  baseCc: 'us',
  lang: 'english',
  pool: { new: 10, sale: 10, upcoming: 10, popular: 10 },
  maxCatalog: 50,
  minCatalog: 1,
  minReviews: 10,
  newUnreviewedMaxAgeDays: 30,
  detailsTtlDays: 7,
  priceBatch: 50,
  adultDescriptorIds: [3, 4],
  detailsDeadlineMinutes: 75,
  fullPriceRefreshUtcHour: 0,
  maxConsecutiveDetailFailures: 10,
  http: { minIntervalMs: 0, maxRetries: 0, baseBackoffMs: 0 },
};

function game(id: number, over: Partial<SteamAppData> = {}): SteamAppData {
  return {
    type: 'game',
    name: `Game ${id}`,
    steam_appid: id,
    is_free: false,
    header_image: 'https://x/h.jpg',
    release_date: { coming_soon: false, date: '1 Jan, 2026' },
    recommendations: { total: 100 },
    content_descriptors: { ids: [] },
    movies: [{ thumbnail: 't', mp4: { max: 'https://x/m.mp4' } }],
    ...over,
  };
}

const html = (ids: number[]) => ({
  success: 1,
  results_html: ids.map((i) => `<a data-ds-appid="${i}"></a>`).join(''),
  total_count: 0,
  start: 0,
});

const priceOf = (final: number) => ({
  success: true,
  data: {
    price_overview: { currency: 'USD', initial: final, final, discount_percent: 0, final_formatted: `$${final}` },
  },
});

type Table = Record<string, unknown>;

function fakeHttp(table: Table) {
  const urls: string[] = [];
  const http: HttpClient = {
    async getJson<T>(url: string): Promise<T> {
      urls.push(url);
      if (!(url in table)) throw new Error(`unexpected url ${url}`);
      const v = table[url];
      if (v instanceof Error) throw v;
      return v as T;
    },
    async getText(): Promise<string> {
      throw new Error('not used');
    },
  };
  return { http, urls };
}

const emptyState = (): IngestState => ({ detailsCache: {}, tagsCache: {}, history: {}, previousPrices: {}, previousLikes: {}, previousComments: {} });

function addPopular(t: Table, top: number[], reviewed: number[]) {
  t[searchUrl('popular', 0, 100)] = html(top);
  t[searchUrl('popular-reviews', 0, 100)] = html(reviewed);
  t[searchUrl('popular', 100, 100)] = html([]);
  t[searchUrl('popular-reviews', 100, 100)] = html([]);
}

function baseTable(): Table {
  const t: Table = {};
  t[searchUrl('new', 0, 100)] = html([1, 2, 3]);
  t[searchUrl('sale', 0, 100)] = html([1, 4, 5]);
  t[searchUrl('upcoming', 0, 100)] = html([]);
  // discovery keeps paging until a page adds no new ids
  for (const g of ['new', 'sale', 'upcoming'] as const) t[searchUrl(g, 100, 100)] = html([]);
  addPopular(t, [], []);
  const apps: Record<number, SteamAppData | null> = {
    1: game(1),
    2: game(2, { content_descriptors: { ids: [3] } }),
    3: game(3, { movies: [] }),
    4: null,
    5: game(5),
  };
  for (const [id, data] of Object.entries(apps)) {
    t[detailsUrl(Number(id))] = data ? { [id]: { success: true, data } } : { [id]: { success: false } };
  }
  for (const cc of ['us', 'gb']) {
    t[pricesUrl([1, 5], cc)] = { '1': priceOf(1000), '5': priceOf(500) };
    t[`https://store.steampowered.com/api/featuredcategories?cc=${cc}&l=english`] = {
      specials: { items: [{ id: 1, discount_expiration: 1796490000 }] },
    };
  }
  return t;
}

beforeEach(() => {
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(() => {
  vi.restoreAllMocks();
});

describe('runIngest', () => {
  it('construye catálogo con grupos y calidad', async () => {
    const { http } = fakeHttp(baseTable());
    const res = await runIngest(http, emptyState(), cfg, NOW);
    expect(res.catalog.version).toBe(1);
    expect(res.catalog.generatedAt).toBe(NOW.toISOString());
    expect(res.catalog.games.find((g) => g.appid === 1)!.groups).toEqual(['new', 'sale']);
    expect(res.catalog.games.find((g) => g.appid === 5)!.quality).toBe('ok');
    expect(res.prices.us!.prices['1']!.saleEndsAt).toBe('2026-12-05T17:00:00.000Z');
    expect(res.prices.us!.currency).toBe('USD');
    expect(res.state.history.us!['1']!.lowestFinal).toBe(1000);
    expect(res.state.previousPrices).toEqual(res.prices);
  });

  it('writes likes from counts and 0 when missing', async () => {
    const { http } = fakeHttp(baseTable());
    const res = await runIngest(http, emptyState(), cfg, NOW, Date.now, { likeCounts: async () => ({ '1': 7, '99': 4 }) });
    expect(res.catalog.games.map((g) => [g.appid, g.likes]).sort()).toEqual([[1, 7], [5, 0]]);
    expect(res.state.previousLikes).toEqual({ '1': 7, '5': 0 });
  });

  it('stamps likesAt at the moment of the read, not at the start of the run', async () => {
    const { http } = fakeHttp(baseTable());
    let t = 0;
    const clock = () => t;
    const res = await runIngest(http, emptyState(), cfg, NOW, clock, {
      likeCounts: async () => ({ '1': 7 }),
    });
    expect(res.catalog.likesAt).toBe(NOW.toISOString());
    const { http: http2 } = fakeHttp(baseTable());
    let calls = 0;
    const slow = () => (calls++ === 0 ? 0 : 20 * 60_000);
    const res2 = await runIngest(http2, emptyState(), cfg, NOW, slow, { likeCounts: async () => ({ '1': 7 }) });
    expect(res2.catalog.generatedAt).toBe(NOW.toISOString());
    expect(res2.catalog.likesAt).toBe(new Date(NOW.getTime() + 20 * 60_000).toISOString());
    expect(t).toBe(0);
  });

  it('omits likesAt when no counts were read', async () => {
    const { http } = fakeHttp(baseTable());
    expect((await runIngest(http, emptyState(), cfg, NOW)).catalog).not.toHaveProperty('likesAt');
    const { http: http2 } = fakeHttp(baseTable());
    const res = await runIngest(http2, emptyState(), cfg, NOW, Date.now, {
      likeCounts: async () => { throw new Error('boom'); },
    });
    expect(res.catalog).not.toHaveProperty('likesAt');
  });

  it('keeps the previous likesAt when the previous likes are reused', async () => {
    const prev = '2026-12-01T00:00:00.000Z';
    const failing = emptyState();
    failing.previousLikesAt = prev;
    const { http } = fakeHttp(baseTable());
    const res = await runIngest(http, failing, cfg, NOW, Date.now, { likeCounts: async () => { throw new Error('boom'); } });
    expect(res.catalog.likesAt).toBe(prev);
    const none = emptyState();
    none.previousLikesAt = prev;
    const { http: http2 } = fakeHttp(baseTable());
    expect((await runIngest(http2, none, cfg, NOW)).catalog.likesAt).toBe(prev);
    const fresh = emptyState();
    fresh.previousLikesAt = prev;
    const { http: http3 } = fakeHttp(baseTable());
    const read = await runIngest(http3, fresh, cfg, NOW, () => 0, { likeCounts: async () => ({}) });
    expect(read.catalog.likesAt).toBe(NOW.toISOString());
  });

  it('keeps going when the counts read fails', async () => {
    const state = emptyState();
    state.previousLikes = { '1': 9 };
    const { http } = fakeHttp(baseTable());
    const res = await runIngest(http, state, cfg, NOW, Date.now, {
      likeCounts: async () => {
        throw new Error('boom');
      },
    });
    expect(res.catalog.games.map((g) => [g.appid, g.likes]).sort()).toEqual([[1, 9], [5, 0]]);
  });

  it('keeps previous likes when no loader is given', async () => {
    const state = emptyState();
    state.previousLikes = { '5': 2 };
    const { http } = fakeHttp(baseTable());
    const res = await runIngest(http, state, cfg, NOW);
    expect(res.catalog.games.map((g) => [g.appid, g.likes]).sort()).toEqual([[1, 0], [5, 2]]);
  });

  it('writes comments from counts and 0 when missing', async () => {
    const { http } = fakeHttp(baseTable());
    const res = await runIngest(http, emptyState(), cfg, NOW, Date.now, { commentCounts: async () => ({ '1': 3 }) });
    expect(res.catalog.games.map((g) => [g.appid, g.comments]).sort()).toEqual([[1, 3], [5, 0]]);
    expect(res.state.previousComments).toEqual({ '1': 3, '5': 0 });
  });

  it('keeps previous comments when the read fails', async () => {
    const state = emptyState();
    state.previousComments = { '1': 9 };
    const { http } = fakeHttp(baseTable());
    const res = await runIngest(http, state, cfg, NOW, Date.now, {
      commentCounts: async () => { throw new Error('boom'); },
    });
    expect(res.catalog.games.map((g) => [g.appid, g.comments]).sort()).toEqual([[1, 9], [5, 0]]);
    expect(res.state.previousComments).toEqual({ '1': 9, '5': 0 });
  });

  it('comments are 0 without loader and without previous', async () => {
    const { http } = fakeHttp(baseTable());
    const res = await runIngest(http, emptyState(), cfg, NOW);
    expect(res.catalog.games.map((g) => g.comments)).toEqual([0, 0]);
  });

  it('usa la caché vigente sin pedir detalles', async () => {
    const state = emptyState();
    state.detailsCache['1'] = { fetchedAt: '2026-11-30T00:00:00Z', data: game(1) };
    const { http, urls } = fakeHttp(baseTable());
    await runIngest(http, state, cfg, NOW);
    expect(urls).not.toContain(detailsUrl(1));
    expect(urls).toContain(detailsUrl(5));
  });

  describe('a cached game whose release date has come', () => {
    const upcoming = (date: string) => game(1, { release_date: { coming_soon: true, date } });
    const run = async (date: string, table = baseTable()) => {
      const state = emptyState();
      state.detailsCache['1'] = { fetchedAt: '2026-11-30T00:00:00Z', data: upcoming(date) };
      const { http, urls } = fakeHttp(table);
      const res = await runIngest(http, state, cfg, NOW);
      return { urls, game: res.catalog.games.find((g) => g.appid === 1)! };
    };

    it('is fetched again from its release day, so it stops being "coming soon"', async () => {
      for (const date of ['Dec 1, 2026', '29 Nov, 2026']) {
        const { urls, game: g } = await run(date);
        expect(urls).toContain(detailsUrl(1));
        expect(g.comingSoon).toBe(false);
      }
    });

    it('keeps using the cache while the date is ahead or unknown', async () => {
      for (const date of ['Dec 2, 2026', 'Coming soon', 'December 2026']) {
        const { urls, game: g } = await run(date);
        expect(urls).not.toContain(detailsUrl(1));
        expect(g.comingSoon).toBe(true);
      }
    });

    it('keeps the cached game when Steam does not answer', async () => {
      const table = baseTable();
      table[detailsUrl(1)] = new HttpError(500, detailsUrl(1));
      const { game: g } = await run('Nov 29, 2026', table);
      expect(g.comingSoon).toBe(true);
    });
  });

  it('excluye adultos, sin tráiler y retirados', async () => {
    const { http } = fakeHttp(baseTable());
    const res = await runIngest(http, emptyState(), cfg, NOW);
    expect(res.catalog.games.map((g) => g.appid).sort()).toEqual([1, 5]);
  });

  it('lanza CatalogTooSmallError si el parser no encuentra juegos', async () => {
    const t: Table = {};
    for (const g of ['new', 'sale', 'upcoming'] as const) t[searchUrl(g, 0, 100)] = html([]);
    addPopular(t, [], []);
    const { http, urls } = fakeHttp(t);
    await expect(runIngest(http, emptyState(), cfg, NOW)).rejects.toBeInstanceOf(CatalogTooSmallError);
    expect(urls.some((u) => u.includes('filters=price_overview'))).toBe(false);
  });

  it('conserva precios anteriores de una región que falla', async () => {
    const t = baseTable();
    t[pricesUrl([1, 5], 'gb')] = new HttpError(503, 'x');
    const prev: RegionPrices = {
      version: 1, region: 'gb', currency: 'GBP', generatedAt: '2026-11-01T00:00:00Z',
      prices: { '1': { initial: 1, final: 1, discountPercent: 0, formatted: '£1' } },
    };
    const state = emptyState();
    state.previousPrices.gb = prev;
    const { http } = fakeHttp(t);
    const res = await runIngest(http, state, cfg, NOW);
    expect(res.prices.gb).toEqual(prev);
    expect(res.prices.us).toBeDefined();
    expect(res.state.previousPrices).toEqual(res.prices);
  });

  it('omite una región que falla sin precios anteriores', async () => {
    const t = baseTable();
    t[pricesUrl([1, 5], 'gb')] = new HttpError(503, 'x');
    const { http } = fakeHttp(t);
    const res = await runIngest(http, emptyState(), cfg, NOW);
    expect(res.prices.gb).toBeUndefined();
  });

  it('un juego que falla no tumba la ejecución ni se cachea', async () => {
    const t = baseTable();
    t[detailsUrl(5)] = new HttpError(503, 'x');
    t[pricesUrl([1], 'us')] = { '1': priceOf(1000) };
    t[pricesUrl([1], 'gb')] = { '1': priceOf(1000) };
    const { http } = fakeHttp(t);
    const res = await runIngest(http, emptyState(), cfg, NOW);
    expect(res.catalog.games.map((g) => g.appid)).toEqual([1]);
    expect(res.state.detailsCache['5']).toBeUndefined();
    expect(res.state.detailsCache['4']).toEqual({ fetchedAt: NOW.toISOString(), data: null });
  });

  it('si falla solo la fecha de fin de oferta conserva los precios frescos', async () => {
    const t = baseTable();
    t['https://store.steampowered.com/api/featuredcategories?cc=us&l=english'] = new HttpError(503, 'x');
    const { http } = fakeHttp(t);
    const res = await runIngest(http, emptyState(), cfg, NOW);
    expect(res.prices.us!.generatedAt).toBe(NOW.toISOString());
    expect(res.prices.us!.prices['1']!.saleEndsAt).toBeUndefined();
    expect(res.prices.us!.prices['1']!.final).toBe(1000);
  });

  it('tras el plazo no pide más detalles no cacheados pero usa los cacheados', async () => {
    const t = baseTable();
    const state = emptyState();
    state.detailsCache['5'] = { fetchedAt: '2026-11-30T00:00:00Z', data: game(5) };
    const { http, urls } = fakeHttp(t);
    const isDetail = (u: string) => u.includes('appids=') && !u.includes('price_overview');
    const clock = () => (urls.some(isDetail) ? 76 * 60_000 : 0);
    const res = await runIngest(http, state, cfg, NOW, clock);
    const detailUrls = urls.filter(isDetail);
    // first uncached id fetched, then deadline trips
    expect(detailUrls.length).toBe(1);
    expect(res.catalog.games.map((g) => g.appid)).toContain(5);
    expect(console.warn).toHaveBeenCalled();
  });

  it('tras N fallos consecutivos deja de pedir detalles no cacheados', async () => {
    const t: Table = {};
    const ids = Array.from({ length: 12 }, (_, i) => i + 1);
    t[searchUrl('new', 0, 100)] = html(ids);
    t[searchUrl('sale', 0, 100)] = html([]);
    t[searchUrl('upcoming', 0, 100)] = html([]);
    for (const g of ['new', 'sale', 'upcoming'] as const) t[searchUrl(g, 100, 100)] = html([]);
    addPopular(t, [], []);
    for (const id of ids) t[detailsUrl(id)] = new HttpError(503, 'x');
    const { http, urls } = fakeHttp(t);
    const state = emptyState();
    state.detailsCache['12'] = { fetchedAt: '2026-11-30T00:00:00Z', data: game(12) };
    t[pricesUrl([12], 'us')] = { '12': priceOf(1) };
    t[pricesUrl([12], 'gb')] = { '12': priceOf(1) };
    for (const cc of ['us', 'gb']) t[`https://store.steampowered.com/api/featuredcategories?cc=${cc}&l=english`] = {};
    const res = await runIngest(http, state, { ...cfg, pool: { new: 20, sale: 20, upcoming: 20, popular: 20 } }, NOW);
    for (let id = 1; id <= 10; id++) expect(urls).toContain(detailsUrl(id));
    expect(urls).not.toContain(detailsUrl(11));
    expect(res.catalog.games.map((g) => g.appid)).toEqual([12]);
  });

  it('poda la caché antigua fuera del catálogo', async () => {
    const state = emptyState();
    state.detailsCache['999'] = { fetchedAt: '2026-01-01T00:00:00Z', data: null };
    state.detailsCache['998'] = { fetchedAt: '2026-11-25T00:00:00Z', data: null };
    const { http } = fakeHttp(baseTable());
    const res = await runIngest(http, state, cfg, NOW);
    expect(res.state.detailsCache['999']).toBeUndefined();
    expect(res.state.detailsCache['998']).toBeDefined();
  });

  it('popular games get the popular group and count toward maxCatalog', async () => {
    const t = baseTable();
    addPopular(t, [1, 20, 21], [21, 22]);
    for (const id of [20, 21, 22]) t[detailsUrl(id)] = { [id]: { success: true, data: game(id) } };
    for (const cc of ['us', 'gb']) t[pricesUrl([1, 5, 20, 21, 22], cc)] = { '1': priceOf(1000), '5': priceOf(500), '20': priceOf(1), '21': priceOf(1), '22': priceOf(1) };
    const { http } = fakeHttp(t);
    const res = await runIngest(http, emptyState(), cfg, NOW);
    const groupsOf = (id: number) => res.catalog.games.find((g) => g.appid === id)!.groups;
    expect(groupsOf(1)).toEqual(['new', 'sale', 'popular']);
    expect(groupsOf(20)).toEqual(['popular']);
    expect(groupsOf(21)).toEqual(['popular']);
    // maxCatalog caps the merged list, popular last in the interleave
    // round-robin order is 1, 2, 4, 21, 3 (5, 20 and 22 are cut); 2, 4 and 3 are not publishable
    const capped = await runIngest(fakeHttp(t).http, emptyState(), { ...cfg, maxCatalog: 5 }, NOW);
    expect(capped.catalog.games.map((g) => g.appid)).toEqual([1, 21]);
  });

  it('a deadline-limited run still publishes the cached games', async () => {
    const t: Table = {};
    const ids = Array.from({ length: 120 }, (_, i) => i + 1);
    t[searchUrl('new', 0, 100)] = html(ids.slice(0, 100));
    t[searchUrl('new', 100, 100)] = html(ids.slice(100));
    t[searchUrl('new', 200, 100)] = html([]);
    for (const g of ['sale', 'upcoming'] as const) {
      t[searchUrl(g, 0, 100)] = html([]);
      t[searchUrl(g, 100, 100)] = html([]);
    }
    addPopular(t, [], []);
    const state = emptyState();
    const cached = ids.slice(0, 100);
    for (const id of cached) state.detailsCache[String(id)] = { fetchedAt: '2026-11-30T00:00:00Z', data: game(id) };
    for (const id of ids.slice(100)) t[detailsUrl(id)] = { [id]: { success: true, data: game(id) } };
    for (const cc of ['us', 'gb']) {
      t[pricesUrl(cached, cc)] = Object.fromEntries(cached.map((id) => [String(id), priceOf(100)]));
      t[`https://store.steampowered.com/api/featuredcategories?cc=${cc}&l=english`] = {};
    }
    const { http, urls } = fakeHttp(t);
    let calls = 0;
    const clock = () => (calls++ === 0 ? 0 : 76 * 60_000);
    const config = { ...cfg, minCatalog: 100, maxCatalog: 5000, pool: { new: 200, sale: 0, upcoming: 0, popular: 0 } };
    // the clock passes the deadline right after the start, before any uncached app
    const res = await runIngest(http, state, config, NOW, clock);
    expect(res.catalog.games.map((g) => g.appid)).toEqual(cached);
    expect(urls).not.toContain(detailsUrl(101));
  });

  it('a deadline-limited run publishes games whose cache entries are older than the TTL', async () => {
    const t = baseTable();
    const state = emptyState();
    state.detailsCache['1'] = { fetchedAt: '2026-11-01T00:00:00Z', data: game(1) };
    state.detailsCache['5'] = { fetchedAt: '2026-11-01T00:00:00Z', data: game(5) };
    const { http, urls } = fakeHttp(t);
    let calls = 0;
    const clock = () => (calls++ === 0 ? 0 : 76 * 60_000);
    const res = await runIngest(http, state, cfg, NOW, clock);
    expect(res.catalog.games.map((g) => g.appid)).toEqual([1, 5]);
    expect(urls).not.toContain(detailsUrl(1));
    expect(urls).not.toContain(detailsUrl(5));
    expect(state.detailsCache['1']!.fetchedAt).toBe('2026-11-01T00:00:00Z');
  });

  it('a fetch failure on a stale entry publishes the stale data', async () => {
    const t = baseTable();
    t[detailsUrl(1)] = new HttpError(503, 'x');
    const state = emptyState();
    state.detailsCache['1'] = { fetchedAt: '2026-11-01T00:00:00Z', data: game(1) };
    const { http } = fakeHttp(t);
    const res = await runIngest(http, state, cfg, NOW);
    expect(res.catalog.games.map((g) => g.appid)).toEqual([1, 5]);
    expect(res.state.detailsCache['1']!.fetchedAt).toBe('2026-11-01T00:00:00Z');
  });

  const tagList = { response: { tags: [{ tagid: 1, name: 'Action' }, { tagid: 2, name: 'RPG' }] } };
  const item = (appid: number, tagids: number[]) => ({
    appid,
    tagids,
    tags: tagids.map((tagid, i) => ({ tagid, weight: i })),
    content_descriptorids: [],
  });

  it('games carry cached tags and fresh ones are fetched in batches', async () => {
    const t = baseTable();
    t[tagListUrl('english')] = tagList;
    t[itemsUrl([5])] = { response: { store_items: [item(5, [1, 2, 99])] } };
    const state = emptyState();
    state.tagsCache['1'] = { fetchedAt: '2026-11-30T00:00:00Z', tags: ['Indie'], reviews: null };
    const { http, urls } = fakeHttp(t);
    const res = await runIngest(http, state, cfg, NOW);
    const tagsOf = (id: number) => res.catalog.games.find((g) => g.appid === id)!.tags;
    expect(tagsOf(1)).toEqual(['Indie']);
    expect(tagsOf(5)).toEqual(['RPG', 'Action']);
    expect(urls).not.toContain(itemsUrl([1, 5]));
    expect(res.state.tagsCache['5']).toEqual({ fetchedAt: NOW.toISOString(), tags: ['RPG', 'Action'], reviews: null });
  });

  describe('reviews and Steam Deck', () => {
    const rated = (appid: number, count: number, positive: number, deck?: number) => ({
      ...item(appid, [1]),
      reviews: { summary_filtered: { review_count: count, percent_positive: positive } },
      platforms: deck === undefined ? {} : { steam_deck_compat_category: deck },
    });
    // Game 5 as Steam sends many small games: no recommendations at all.
    const uncounted = () => {
      const t = baseTable();
      t[detailsUrl(5)] = { '5': { success: true, data: game(5, { recommendations: undefined }) } };
      t[tagListUrl('english')] = tagList;
      for (const cc of ['us', 'gb']) t[pricesUrl([1], cc)] = { '1': priceOf(1000) };
      return t;
    };
    const run = (t: Table, state = emptyState()) => {
      const { http, urls } = fakeHttp(t);
      return runIngest(http, state, cfg, NOW).then((res) => ({ res, urls, game: (id: number) => res.catalog.games.find((g) => g.appid === id) }));
    };

    it('publishes the real review count, the positive share and the Deck rating', async () => {
      const t = baseTable();
      t[tagListUrl('english')] = tagList;
      t[itemsUrl([1, 5])] = { response: { store_items: [rated(1, 1200, 96, 3), item(5, [1])] } };
      const { game: g } = await run(t);
      expect(g(1)).toMatchObject({ reviewCount: 1200, positive: 96, deck: 3 });
      expect(g(5)!.reviewCount).toBe(100);
      expect(g(5)).not.toHaveProperty('positive');
      expect(g(5)).not.toHaveProperty('deck');
    });

    it('keeps a game whose details carry no review count when it has enough reviews', async () => {
      const t = uncounted();
      t[itemsUrl([1, 5])] = { response: { store_items: [rated(1, 100, 80), rated(5, 521, 96)] } };
      for (const cc of ['us', 'gb']) t[pricesUrl([1, 5], cc)] = { '1': priceOf(1000), '5': priceOf(500) };
      const { game: g } = await run(t);
      expect(g(5)).toMatchObject({ reviewCount: 521, positive: 96, quality: 'ok' });
    });

    it('still leaves out a game with too few reviews, and remembers it so it is not asked again', async () => {
      const t = uncounted();
      t[itemsUrl([1, 5])] = { response: { store_items: [rated(1, 100, 80), rated(5, 4, 100)] } };
      const first = await run(t);
      expect(first.game(5)).toBeUndefined();
      const again = await run(t, first.res.state);
      expect(again.urls.some((u) => u.includes('GetItems'))).toBe(false);
      expect(again.game(1)).toMatchObject({ reviewCount: 100, positive: 80 });
    });

    it('without an answer it decides with the count of the details, as before', async () => {
      const t = uncounted();
      t[itemsUrl([1, 5])] = new HttpError(503, 'x');
      const { game: g } = await run(t);
      expect(g(1)!.reviewCount).toBe(100);
      expect(g(5)).toBeUndefined();
    });

    it('asks again for the entries cached before reviews were kept, and keeps their tags if that fails', async () => {
      const t = baseTable();
      t[tagListUrl('english')] = tagList;
      t[itemsUrl([1, 5])] = new HttpError(503, 'x');
      const state = emptyState();
      for (const id of ['1', '5']) state.tagsCache[id] = { fetchedAt: '2026-11-30T00:00:00Z', tags: ['Indie'] };
      const { urls, game: g } = await run(t, state);
      expect(urls).toContain(itemsUrl([1, 5]));
      expect(g(1)!.tags).toEqual(['Indie']);
    });

    it('a game let in by its real reviews still goes through the adult tags', async () => {
      const t = uncounted();
      const state = emptyState();
      state.tagsCache['1'] = { fetchedAt: '2026-11-30T00:00:00Z', tags: [], reviews: null };
      state.tagsCache['5'] = { fetchedAt: '2026-11-30T00:00:00Z', tags: ['Hentai'], reviews: { count: 500, positive: 95 } };
      const { game: g } = await run(t, state);
      expect(g(5)).toBeUndefined();
    });
  });

  it('leaves out the games whose tags say they are adult, and publishes no price for them', async () => {
    const t = baseTable();
    const state = emptyState();
    state.tagsCache['1'] = { fetchedAt: '2026-11-30T00:00:00Z', tags: ['Anime', 'Hentai'] };
    state.tagsCache['5'] = { fetchedAt: '2026-11-30T00:00:00Z', tags: ['Cozy', 'Casual', 'Cute', 'Indie', 'Farming', '2D', 'Music', 'Relaxing', 'Hentai'] };
    for (const cc of ['us', 'gb']) t[pricesUrl([5], cc)] = { '5': priceOf(500) };
    const { http } = fakeHttp(t);
    const res = await runIngest(http, state, cfg, NOW);
    expect(res.catalog.games.map((g) => g.appid)).toEqual([5]);
    expect(Object.keys(res.prices.us!.prices)).toEqual(['5']);
  });

  it('a tags failure publishes games with empty tags', async () => {
    const t = baseTable();
    t[tagListUrl('english')] = new HttpError(503, 'x');
    const state = emptyState();
    state.tagsCache['1'] = { fetchedAt: '2026-11-01T00:00:00Z', tags: ['Stale'] };
    const { http } = fakeHttp(t);
    const res = await runIngest(http, state, cfg, NOW);
    expect(res.catalog.games.map((g) => g.appid)).toEqual([1, 5]);
    expect(res.catalog.games.find((g) => g.appid === 1)!.tags).toEqual(['Stale']);
    expect(res.catalog.games.find((g) => g.appid === 5)!.tags).toEqual([]);
    expect(res.state.tagsCache['1']!.fetchedAt).toBe('2026-11-01T00:00:00Z');
  });

  it('a failed tags batch is skipped and later batches still get tags', async () => {
    const t: Table = {};
    const ids = Array.from({ length: 60 }, (_, k) => k + 1);
    t[searchUrl('new', 0, 100)] = html(ids);
    t[searchUrl('new', 100, 100)] = html([]);
    for (const g of ['sale', 'upcoming'] as const) {
      t[searchUrl(g, 0, 100)] = html([]);
      t[searchUrl(g, 100, 100)] = html([]);
    }
    addPopular(t, [], []);
    for (const id of ids) t[detailsUrl(id)] = { [id]: { success: true, data: game(id) } };
    for (const cc of ['us', 'gb']) {
      t[pricesUrl(ids, cc)] = Object.fromEntries(ids.map((id) => [String(id), priceOf(1)]));
      t[`https://store.steampowered.com/api/featuredcategories?cc=${cc}&l=english`] = {};
    }
    t[tagListUrl('english')] = tagList;
    t[itemsUrl(ids.slice(0, 50))] = new HttpError(503, 'x');
    t[itemsUrl(ids.slice(50))] = { response: { store_items: ids.slice(50).map((id) => item(id, [2])) } };
    const state = emptyState();
    state.tagsCache['1'] = { fetchedAt: '2026-11-01T00:00:00Z', tags: ['Stale'] };
    const { http } = fakeHttp(t);
    const res = await runIngest(http, state, { ...cfg, maxCatalog: 100, pool: { new: 100, sale: 0, upcoming: 0, popular: 0 } }, NOW);
    const tagsOf = (id: number) => res.catalog.games.find((g) => g.appid === id)!.tags;
    expect(tagsOf(1)).toEqual(['Stale']);
    expect(tagsOf(2)).toEqual([]);
    expect(tagsOf(55)).toEqual(['RPG']);
  });

  it('never logs the api key', async () => {
    vi.stubEnv('STEAM_API_KEY', 'sekret');
    for (const failure of [new HttpError(503, `${tagListUrl('english', 'sekret')}`), new Error('x')]) {
      const t = baseTable();
      t[tagListUrl('english', 'sekret')] = failure;
      const { http } = fakeHttp(t);
      await runIngest(http, emptyState(), cfg, NOW);
    }
    const logged = JSON.stringify((console.warn as ReturnType<typeof vi.fn>).mock.calls);
    expect(logged).toContain('tags phase failed');
    expect(logged).not.toContain('sekret');
    vi.unstubAllEnvs();
  });

  describe('price refresh budget', () => {
    const DAY = new Date('2026-12-01T12:00:00Z');
    const prev = (cc: string, prices: RegionPrices['prices']): RegionPrices => ({
      version: 1, region: cc, currency: 'USD', generatedAt: '2026-12-01T06:00:00Z', prices,
    });
    const entry = (final: number, discountPercent = 0) => ({
      initial: discountPercent ? final * 2 : final, final, discountPercent, formatted: `$${final}`,
    });

    // 1 and 5 are in the sale group; 9 is only in the new group;
    // 6, 7, 8 are plain popular games.
    function table(): Table {
      const t = baseTable();
      t[searchUrl('new', 0, 100)] = html([1, 2, 3, 9]);
      addPopular(t, [6, 7, 8], []);
      for (const id of [6, 7, 8, 9]) t[detailsUrl(id)] = { [id]: { success: true, data: game(id) } };
      return t;
    }

    function priceHttp(t: Table, failCc?: string) {
      const requested: Record<string, number[]> = {};
      const fake = fakeHttp(t);
      const inner = fake.http;
      const http: HttpClient = {
        ...inner,
        async getJson<T>(url: string): Promise<T> {
          const m = /appdetails\?appids=([\d,]+)&cc=(\w+)&filters=price_overview/.exec(url);
          if (!m) return inner.getJson<T>(url);
          const ids = m[1]!.split(',').map(Number);
          (requested[m[2]!] ??= []).push(...ids);
          if (m[2] === failCc) throw new HttpError(503, 'x');
          // game 7 would be cheaper if it were requested
          return Object.fromEntries(ids.map((id) => [String(id), priceOf(id === 7 ? 500 : id * 100)])) as T;
        },
      };
      return { http, requested, urls: fake.urls };
    }

    function stateWithPrevious(): IngestState {
      const state = emptyState();
      for (const cc of ['us', 'gb']) {
        state.previousPrices[cc] = prev(cc, {
          '1': entry(900), '5': entry(450), '6': entry(300, 50), '7': entry(700), '9': entry(900),
        });
      }
      return state;
    }

    const sorted = (ids: number[] | undefined) => [...(ids ?? [])].sort((a, b) => a - b);

    it('a daytime run refreshes only sale, new, previously discounted and unpriced games', async () => {
      const { http, requested } = priceHttp(table());
      const res = await runIngest(http, stateWithPrevious(), cfg, DAY);
      for (const cc of ['us', 'gb']) {
        expect(sorted(requested[cc])).toEqual([1, 5, 6, 8, 9]);
        expect(res.prices[cc]!.prices['7']).toEqual(entry(700));
        expect(res.prices[cc]!.prices['8']!.final).toBe(800);
        expect(res.prices[cc]!.prices['6']!.final).toBe(600);
      }
    });

    it('a region without a previous file gets a full refresh', async () => {
      const state = stateWithPrevious();
      state.previousPrices = { us: state.previousPrices.us! };
      const { http, requested } = priceHttp(table());
      await runIngest(http, state, cfg, DAY);
      expect(sorted(requested.gb)).toEqual([1, 5, 6, 7, 8, 9]);
      expect(sorted(requested.us)).toEqual([1, 5, 6, 8, 9]);
    });

    it('the first run of the day refreshes every paid game', async () => {
      const { http, requested } = priceHttp(table());
      await runIngest(http, stateWithPrevious(), cfg, new Date('2026-12-01T05:17:00Z'));
      expect(sorted(requested.us)).toEqual([1, 5, 6, 7, 8, 9]);
      const later = priceHttp(table());
      await runIngest(later.http, stateWithPrevious(), cfg, new Date('2026-12-01T06:17:00Z'));
      expect(later.requested.us).not.toContain(7);
    });

    it('reused prices leave the price history unchanged', async () => {
      const state = stateWithPrevious();
      const before = { lastFinal: 700, lowestFinal: 650, lowestAt: '2026-10-01T00:00:00Z', updatedAt: '2026-12-01T06:00:00Z' };
      state.history.us = { '7': before };
      const { http, requested } = priceHttp(table());
      const res = await runIngest(http, state, cfg, DAY);
      expect(requested.us).not.toContain(7);
      const after = res.state.history.us!['7']!;
      expect(after.lastFinal).toBe(700);
      expect(after.lowestFinal).toBe(650);
      expect(after.lowestAt).toBe(before.lowestAt);
    });

    it('refreshes a game whose previous final is below its initial even at 0 percent', async () => {
      const state = stateWithPrevious();
      state.previousPrices.us!.prices['7'] = { initial: 800, final: 700, discountPercent: 0, formatted: '$700' };
      const { http, requested } = priceHttp(table());
      const res = await runIngest(http, state, cfg, DAY);
      expect(requested.us).toContain(7);
      expect(res.prices.us!.prices['7']!.final).toBe(500);
    });

    it('a daytime run with nothing to refresh makes no price requests and keeps the currency', async () => {
      const t = table();
      t[searchUrl('new', 0, 100)] = html([]);
      t[searchUrl('sale', 0, 100)] = html([]);
      addPopular(t, [7], []);
      const state = emptyState();
      for (const cc of ['us', 'gb']) {
        state.previousPrices[cc] = { ...prev(cc, { '7': entry(700) }), currency: cc === 'gb' ? 'GBP' : 'USD' };
      }
      const { http, requested, urls } = priceHttp(t);
      const res = await runIngest(http, state, cfg, DAY);
      expect(requested).toEqual({});
      expect(urls.some((u) => u.includes('featuredcategories'))).toBe(false);
      expect(res.prices.gb!.currency).toBe('GBP');
      expect(res.prices.gb!.prices).toEqual({ '7': entry(700) });
      expect(res.prices.us!.prices).toEqual({ '7': entry(700) });
    });

    it('a daytime run keeps the previous file and history of a region whose fetch fails', async () => {
      const state = stateWithPrevious();
      state.history.gb = { '7': { lastFinal: 700, lowestFinal: 650, lowestAt: '2026-10-01T00:00:00Z', updatedAt: '2026-12-01T06:00:00Z' } };
      const historyBefore = structuredClone(state.history.gb);
      const previousGb = state.previousPrices.gb;
      const { http } = priceHttp(table(), 'gb');
      const res = await runIngest(http, state, cfg, DAY);
      expect(res.prices.gb).toEqual(previousGb);
      expect(res.state.history.gb).toEqual(historyBefore);
      expect(res.prices.us!.prices['8']).toBeDefined();
    });

    it('a daytime run does a full refresh when the last one is 20 hours old or more', async () => {
      const state = stateWithPrevious();
      state.lastFullPriceRefreshAt = '2026-11-30T15:00:00Z';
      const { http, requested } = priceHttp(table());
      const res = await runIngest(http, state, cfg, DAY);
      expect(sorted(requested.us)).toEqual([1, 5, 6, 7, 8, 9]);
      expect(res.state.lastFullPriceRefreshAt).toBe(DAY.toISOString());
    });

    it('a daytime run keeps the partial refresh and the old stamp when the last full one is recent', async () => {
      const state = stateWithPrevious();
      state.lastFullPriceRefreshAt = '2026-11-30T20:00:00Z';
      const { http, requested } = priceHttp(table());
      const res = await runIngest(http, state, cfg, DAY);
      expect(requested.us).not.toContain(7);
      expect(res.state.lastFullPriceRefreshAt).toBe('2026-11-30T20:00:00Z');
    });

    it('a run that already used about 70 minutes falls back to a partial refresh and keeps the stamp', async () => {
      const state = stateWithPrevious();
      state.lastFullPriceRefreshAt = '2026-11-30T05:00:00Z';
      let calls = 0;
      const clock = () => (calls++ === 0 ? 0 : 71 * 60_000);
      const { http, requested } = priceHttp(table());
      const res = await runIngest(http, state, cfg, new Date('2026-12-01T05:17:00Z'), clock);
      expect(requested.us).not.toContain(7);
      expect(res.state.lastFullPriceRefreshAt).toBe('2026-11-30T05:00:00Z');
    });

    it('a fast run in the early window still does the full refresh and stamps it', async () => {
      const { http, requested } = priceHttp(table());
      const res = await runIngest(http, stateWithPrevious(), cfg, new Date('2026-12-01T05:17:00Z'), () => 0);
      expect(sorted(requested.us)).toEqual([1, 5, 6, 7, 8, 9]);
      expect(res.state.lastFullPriceRefreshAt).toBe('2026-12-01T05:17:00.000Z');
    });

    it('logs the duration of each phase', async () => {
      const log = vi.spyOn(console, 'log').mockImplementation(() => {});
      const { http } = priceHttp(table());
      await runIngest(http, stateWithPrevious(), cfg, DAY);
      const lines = log.mock.calls.map((c) => String(c[0]));
      for (const phase of ['discovery', 'details', 'tags', 'prices']) {
        expect(lines.some((l) => l.startsWith(phase) && /\d+(\.\d+)?s/.test(l))).toBe(true);
      }
    });
  });
});
