import { formatMoney } from '../src/format';
import { searchStore, fetchLiveGame, fetchStoreDetails, plainText, isLiveEligible, clearStoreMemo } from '../src/steam/storeApi';

type Json = unknown;
const res = (body: Json, ok = true) => ({ ok, status: ok ? 200 : 500, json: async () => body }) as unknown as Response;

const searchBody = (items: Json[]) => ({ total: items.length, items });
const hit = (id: number, extra: Record<string, unknown> = {}) => ({
  type: 'app', id, name: `Game ${id}`, tiny_image: `https://img/${id}.jpg`,
  price: { currency: 'USD', initial: 1999, final: 999 }, ...extra,
});
const itemsBody = (items: Json[]) => ({ response: { store_items: items } });
const tagNames = [
  { tagid: 1, name: 'Action' }, { tagid: 2, name: 'Indie' }, { tagid: 3, name: 'RPG' },
];
const detail = (id: number, extra: Record<string, unknown> = {}) => ({
  type: 'game', name: `Game ${id}`, steam_appid: id, is_free: false, header_image: `https://h/${id}.jpg`,
  genres: [{ description: 'Action' }, { description: 'Adventure' }], categories: [],
  release_date: { coming_soon: false, date: '1 Jan, 2020' },
  price_overview: { currency: 'USD', initial: 1999, final: 999, discount_percent: 50, final_formatted: '$9.99' },
  ...extra,
});

interface Routes {
  search?: () => Response | Promise<Response>;
  items?: () => Response | Promise<Response>;
  details?: (id: number) => Response | Promise<Response>;
  tags?: () => Response | Promise<Response>;
}
function fakeFetch(r: Routes) {
  const calls: string[] = [];
  const fn = jest.fn(async (input: RequestInfo | URL) => {
    const url = String(input);
    calls.push(url);
    if (url.includes('/api/storesearch/')) return r.search!();
    if (url.includes('GetItems')) return r.items ? r.items() : res({}, false);
    if (url.includes('/api/appdetails')) {
      const id = Number(/appids=(\d+)/.exec(url)![1]);
      return r.details!(id);
    }
    if (url.includes('populartags')) return r.tags ? r.tags() : res(tagNames);
    throw new Error('unexpected ' + url);
  });
  return { fn: fn as unknown as typeof fetch, calls, mock: fn };
}

beforeEach(() => clearStoreMemo());

describe('searchStore', () => {
  it('filters adult and unconfirmed results', async () => {
    const f = fakeFetch({
      search: () => res(searchBody([hit(1), hit(2), hit(3)])),
      items: () => res(itemsBody([
        { appid: 1, tags: [{ tagid: 2, weight: 5 }, { tagid: 1, weight: 9 }], content_descriptorids: [] },
        { appid: 2, tagids: [1], content_descriptorids: [1, 3] },
      ])),
    });
    const out = await searchStore('game', 'us', 'english', { fetchFn: f.fn });
    expect(out.map((h) => h.appid)).toEqual([1]);
    expect(out[0]).toMatchObject({ name: 'Game 1', image: 'https://img/1.jpg', tags: ['Action', 'Indie'] });
    expect(out[0]!.price).toMatchObject({ initial: 1999, final: 999, discountPercent: 50 });
    expect(f.calls.filter((u) => u.includes('GetItems'))).toHaveLength(1);
    expect(f.calls.some((u) => u.includes('key='))).toBe(false);
  });

  it('filters games whose tags say they are adult, even without the warning', async () => {
    const f = fakeFetch({
      search: () => res(searchBody([hit(1), hit(2)])),
      items: () => res(itemsBody([{ appid: 1, tagids: [1, 2] }, { appid: 2, tagids: [1, 9130], content_descriptorids: [1, 5] }])),
    });
    const out = await searchStore('game', 'us', 'english', { fetchFn: f.fn });
    expect(out.map((h) => h.appid)).toEqual([1]);
  });

  it('keeps only apps', async () => {
    const f = fakeFetch({
      search: () => res(searchBody([hit(1), hit(2, { type: 'sub' }), hit(3, { type: 'bundle' })])),
      items: () => res(itemsBody([{ appid: 1, tagids: [3] }, { appid: 2, tagids: [3] }, { appid: 3, tagids: [3] }])),
    });
    const out = await searchStore('x', 'us', 'english', { fetchFn: f.fn });
    expect(out.map((h) => h.appid)).toEqual([1]);
  });

  it('marks a free hit so it can say Free instead of showing no price', async () => {
    const f = fakeFetch({
      search: () => res(searchBody([hit(1, { price: undefined }), hit(2)])),
      items: () => res(itemsBody([{ appid: 1, tagids: [1], is_free: true }, { appid: 2, tagids: [1] }])),
    });
    const out = await searchStore('x', 'us', 'english', { fetchFn: f.fn });
    expect(out.map((h) => [h.appid, h.free])).toEqual([[1, true], [2, false]]);
    const g = fakeFetch({
      search: () => res(searchBody([hit(3, { price: undefined })])),
      items: () => res({}, false),
      details: (id) => res({ [id]: { success: true, data: detail(id, { is_free: true, price_overview: undefined }) } }),
    });
    expect((await searchStore('y', 'us', 'english', { fetchFn: g.fn }))[0]!.free).toBe(true);
  });

  it('checks hits through appdetails when GetItems fails', async () => {
    const f = fakeFetch({
      search: () => res(searchBody([hit(1), hit(2)])),
      items: () => res({}, false),
      details: (id) => res({ [id]: { success: true, data: id === 1 ? detail(1) : detail(2, { content_descriptors: { ids: [4] } }) } }),
    });
    const out = await searchStore('x', 'us', 'english', { fetchFn: f.fn });
    expect(out.map((h) => h.appid)).toEqual([1]);
    expect(out[0]!.tags).toEqual(['Action', 'Adventure']);
    expect(out[0]!.price).toMatchObject({ final: 999, formatted: formatMoney(999, 'USD') });
  });

  it('drops hits that neither service confirms', async () => {
    const f = fakeFetch({
      search: () => res(searchBody([hit(1), hit(2)])),
      items: () => { throw new Error('network'); },
      details: (id) => (id === 1 ? res({ 1: { success: false } }) : res({}, false)),
    });
    expect(await searchStore('x', 'us', 'english', { fetchFn: f.fn })).toEqual([]);
  });

  it('returns nothing when the search itself fails', async () => {
    const f = fakeFetch({ search: () => res({}, false) });
    expect(await searchStore('x', 'us', 'english', { fetchFn: f.fn })).toEqual([]);
  });

  it('a request times out after 8 s', async () => {
    jest.useFakeTimers();
    try {
      const fn = jest.fn((_u: unknown, init?: RequestInit) => new Promise<Response>((_, reject) => {
        init?.signal?.addEventListener('abort', () => reject(new Error('aborted')));
      }));
      const p = searchStore('x', 'us', 'english', { fetchFn: fn as unknown as typeof fetch });
      await jest.advanceTimersByTimeAsync(7_999);
      expect(fn.mock.calls[0]![1]!.signal!.aborted).toBe(false);
      await jest.advanceTimersByTimeAsync(2);
      expect(fn.mock.calls[0]![1]!.signal!.aborted).toBe(true);
      expect(await p).toEqual([]);
    } finally {
      jest.useRealTimers();
    }
  });
});

describe('fetchLiveGame', () => {
  it('fetchLiveGame builds a LiveGame with price and tags', async () => {
    const f = fakeFetch({
      details: (id) => res({ [id]: { success: true, data: detail(id) } }),
      items: () => res(itemsBody([{ appid: 7, tags: [{ tagid: 3, weight: 1 }, { tagid: 1, weight: 4 }] }])),
    });
    const out = await fetchLiveGame(7, 'es', 'spanish', { fetchFn: f.fn });
    if (out.kind !== 'ok') throw new Error('expected ok');
    expect(out.game).toMatchObject({ appid: 7, name: 'Game 7', tags: ['Action', 'RPG'], releaseDate: '2020-01-01', trailer: null });
    expect(out.price).toEqual({ initial: 1999, final: 999, discountPercent: 50, formatted: formatMoney(999, 'USD') });
    const url = f.calls.find((u) => u.includes('/api/appdetails'))!;
    expect(url).toContain('cc=ES');
  });

  it('tags and genres stay English whatever the interface language', async () => {
    const f = fakeFetch({
      details: (id) => res({ [id]: { success: true, data: detail(id) } }),
      items: () => res(itemsBody([{ appid: 7, tags: [{ tagid: 3, weight: 1 }, { tagid: 1, weight: 4 }] }])),
    });
    const out = await fetchLiveGame(7, 'es', 'spanish', { fetchFn: f.fn });
    if (out.kind !== 'ok') throw new Error('expected ok');
    expect(out.game.tags).toEqual(['Action', 'RPG']);
    expect(f.calls.find((u) => u.includes('/api/appdetails'))!).toContain('l=english');
    expect(f.calls.find((u) => u.includes('populartags'))!).toMatch(/populartags\/english$/);
    expect(decodeURIComponent(f.calls.find((u) => u.includes('GetItems'))!)).toContain('"language":"english"');
  });

  it('the search fallback also asks appdetails in English', async () => {
    const f = fakeFetch({
      search: () => res(searchBody([hit(1)])),
      items: () => res({}, false),
      details: (id) => res({ [id]: { success: true, data: detail(id) } }),
    });
    const out = await searchStore('x', 'es', 'spanish', { fetchFn: f.fn });
    expect(out[0]!.tags).toEqual(['Action', 'Adventure']);
    expect(f.calls.find((u) => u.includes('/api/appdetails'))!).toContain('l=english');
  });

  it('search hits get English tag names in a Spanish interface', async () => {
    const f = fakeFetch({
      search: () => res(searchBody([hit(1)])),
      items: () => res(itemsBody([{ appid: 1, tagids: [1] }])),
    });
    const out = await searchStore('x', 'es', 'spanish', { fetchFn: f.fn });
    expect(out[0]!.tags).toEqual(['Action']);
    expect(f.calls.find((u) => u.includes('populartags'))!).toMatch(/populartags\/english$/);
  });

  it('fetchLiveGame falls back to genres for tags', async () => {
    const f = fakeFetch({ details: (id) => res({ [id]: { success: true, data: detail(id) } }) });
    const out = await fetchLiveGame(7, 'us', 'english', { fetchFn: f.fn });
    if (out.kind !== 'ok') throw new Error('expected ok');
    expect(out.game.tags).toEqual(['Action', 'Adventure']);
  });

  it('fetchLiveGame reports adult', async () => {
    const f = fakeFetch({
      details: (id) => res({ [id]: { success: true, data: detail(id, { content_descriptors: { ids: [3] } }) } }),
      items: () => res(itemsBody([{ appid: 7, tagids: [1] }])),
    });
    expect(await fetchLiveGame(7, 'us', 'english', { fetchFn: f.fn })).toEqual({ kind: 'adult' });
  });

  it('fetchLiveGame reports adult when GetItems reports an adult descriptor', async () => {
    const f = fakeFetch({
      details: (id) => res({ [id]: { success: true, data: detail(id) } }),
      items: () => res(itemsBody([{ appid: 7, tagids: [1], content_descriptorids: [4] }])),
    });
    expect(await fetchLiveGame(7, 'us', 'english', { fetchFn: f.fn })).toEqual({ kind: 'adult' });
  });

  it('fetchLiveGame reports adult by its tags, even when their names cannot be loaded', async () => {
    const f = fakeFetch({
      details: (id) => res({ [id]: { success: true, data: detail(id) } }),
      items: () => res(itemsBody([{ appid: 7, tagids: [12095, 1, 2, 3, 9130, 6650] }])),
      tags: () => res({}, false),
    });
    expect(await fetchLiveGame(7, 'us', 'english', { fetchFn: f.fn })).toEqual({ kind: 'adult' });
  });

  it('fetchLiveGame reports failed for non-games and failures', async () => {
    const f = fakeFetch({ details: (id) => res({ [id]: { success: true, data: detail(id, { type: 'dlc' }) } }) });
    expect(await fetchLiveGame(7, 'us', 'english', { fetchFn: f.fn })).toEqual({ kind: 'failed' });
    const g = fakeFetch({ details: () => res({}, false) });
    expect(await fetchLiveGame(8, 'us', 'english', { fetchFn: g.fn })).toEqual({ kind: 'failed' });
  });

  it('fetchLiveGame memoizes per appid and region', async () => {
    const f = fakeFetch({ details: (id) => res({ [id]: { success: true, data: detail(id) } }) });
    const a = await fetchLiveGame(7, 'us', 'english', { fetchFn: f.fn });
    const b = await fetchLiveGame(7, 'us', 'english', { fetchFn: f.fn });
    expect(b).toBe(a);
    const count = () => f.calls.filter((u) => u.includes('/api/appdetails')).length;
    expect(count()).toBe(1);
    await fetchLiveGame(7, 'es', 'english', { fetchFn: f.fn });
    expect(count()).toBe(2);
  });
});

describe('isLiveEligible', () => {
  const base = { isFree: false, comingSoon: false } as never;
  const price = { initial: 1, final: 1, discountPercent: 0, formatted: '$1' };
  it('accepts free, upcoming or priced games only', () => {
    expect(isLiveEligible({ ...(base as object), isFree: true } as never, null)).toBe(true);
    expect(isLiveEligible({ ...(base as object), comingSoon: true } as never, null)).toBe(true);
    expect(isLiveEligible(base, price)).toBe(true);
    expect(isLiveEligible(base, null)).toBe(false);
  });
});

describe('fix round 1', () => {
  const eurHit = (id: number) => hit(id, { price: { currency: 'EUR', initial: 2000, final: 1500 } });
  const eurDetail = (id: number, extra: Record<string, unknown> = {}) => detail(id, {
    price_overview: { currency: 'EUR', initial: 2000, final: 1500, discount_percent: 25, final_formatted: '15,00EUR' },
    ...extra,
  });

  it('formats non-USD search prices with the shared formatter (GetItems path)', async () => {
    const f = fakeFetch({
      search: () => res(searchBody([eurHit(1)])),
      items: () => res(itemsBody([{ appid: 1, tagids: [1] }])),
    });
    const [h] = await searchStore('x', 'es', 'english', { fetchFn: f.fn });
    expect(h!.price!.formatted).toBe(formatMoney(1500, 'EUR'));
    expect(h!.currency).toBe('EUR');
  });

  it('formats non-USD prices with the shared formatter (appdetails path)', async () => {
    const f = fakeFetch({
      search: () => res(searchBody([eurHit(1)])),
      items: () => res({}, false),
      details: (id) => res({ [id]: { success: true, data: eurDetail(id) } }),
    });
    const [h] = await searchStore('x', 'es', 'english', { fetchFn: f.fn });
    expect(h!.price!.formatted).toBe(formatMoney(1500, 'EUR'));
    expect(h!.currency).toBe('EUR');
  });

  it.each([
    ['fails', () => res({}, false)],
    ['is empty', () => res([])],
  ])('still returns hits with no tags when the tag-name endpoint %s', async (_n, tags) => {
    const f = fakeFetch({
      search: () => res(searchBody([hit(1)])),
      items: () => res(itemsBody([{ appid: 1, tagids: [1, 2] }])),
      tags,
    });
    const out = await searchStore('x', 'us', 'english', { fetchFn: f.fn });
    expect(out.map((h) => [h.appid, h.tags])).toEqual([[1, []]]);
  });

  it('returns nothing and skips appdetails when aborted after GetItems fails', async () => {
    const ctrl = new AbortController();
    const f = fakeFetch({
      search: () => res(searchBody([hit(1)])),
      items: () => { ctrl.abort(); return res({}, false); },
      details: (id) => res({ [id]: { success: true, data: detail(id) } }),
    });
    expect(await searchStore('x', 'us', 'english', { fetchFn: f.fn, signal: ctrl.signal })).toEqual([]);
    expect(f.calls.some((u) => u.includes('/api/appdetails'))).toBe(false);
  });

  it('drops hits GetItems reports as non-games', async () => {
    const f = fakeFetch({
      search: () => res(searchBody([hit(1), hit(2), hit(3)])),
      items: () => res(itemsBody([
        { appid: 1, type: 0, tagids: [1] }, { appid: 2, type: 4, tagids: [1] }, { appid: 3, type: 2, tagids: [1] },
      ])),
    });
    const out = await searchStore('x', 'us', 'english', { fetchFn: f.fn });
    expect(out.map((h) => h.appid)).toEqual([1]);
  });

  it('drops non-games on the appdetails fallback path', async () => {
    const f = fakeFetch({
      search: () => res(searchBody([hit(1), hit(2)])),
      items: () => res({}, false),
      details: (id) => res({ [id]: { success: true, data: detail(id, id === 2 ? { type: 'dlc' } : {}) } }),
    });
    const out = await searchStore('x', 'us', 'english', { fetchFn: f.fn });
    expect(out.map((h) => h.appid)).toEqual([1]);
  });
});

describe('fetchStoreDetails', () => {
  const shots = (n: number) => Array.from({ length: n }, (_, i) => ({ path_thumbnail: `https://t/${i}.jpg`, path_full: `https://f/${i}.jpg` }));
  const full = (id: number) => detail(id, {
    short_description: 'Fast &amp; <b>fun</b><br>game',
    screenshots: shots(8), developers: ['Dev A'], publishers: ['Pub B'],
  });
  const ok = (id: number) => res({ [id]: { success: true, data: full(id) } });

  it('fetchStoreDetails asks appdetails in the app language and region', async () => {
    const f = fakeFetch({ details: (id) => ok(id) });
    await fetchStoreDetails(7, 'co', 'spanish', { fetchFn: f.fn });
    expect(f.calls[0]).toContain('appids=7');
    expect(f.calls[0]).toContain('cc=CO');
    expect(f.calls[0]).toContain('l=spanish');
  });

  it('fetchStoreDetails returns description, up to 6 screenshots, developers, publishers and price', async () => {
    const f = fakeFetch({ details: (id) => ok(id) });
    const out = await fetchStoreDetails(7, 'us', 'english', { fetchFn: f.fn });
    expect(out!.description).toBe('Fast & fun game');
    expect(out!.screenshots).toHaveLength(6);
    expect(out!.screenshots[0]).toEqual({ thumb: 'https://t/0.jpg', full: 'https://f/0.jpg' });
    expect(out!.developers).toEqual(['Dev A']);
    expect(out!.publishers).toEqual(['Pub B']);
    expect(out!.price).toEqual({ initial: 1999, final: 999, discountPercent: 50, formatted: formatMoney(999, 'USD') });
    expect(out!.currency).toBe('USD');
  });

  it('fetchStoreDetails returns null on success false, a network error or a timeout', async () => {
    const a = fakeFetch({ details: (id) => res({ [id]: { success: false } }) });
    expect(await fetchStoreDetails(7, 'us', 'english', { fetchFn: a.fn })).toBeNull();
    const b = fakeFetch({ details: () => { throw new Error('offline'); } });
    expect(await fetchStoreDetails(8, 'us', 'english', { fetchFn: b.fn })).toBeNull();
    jest.useFakeTimers();
    try {
      const fn = jest.fn((_u: unknown, init?: RequestInit) => new Promise<Response>((_, reject) => {
        init?.signal?.addEventListener('abort', () => reject(new Error('aborted')));
      }));
      const p = fetchStoreDetails(9, 'us', 'english', { fetchFn: fn as unknown as typeof fetch });
      await jest.advanceTimersByTimeAsync(8_001);
      expect(await p).toBeNull();
    } finally {
      jest.useRealTimers();
    }
  });

  it('leaving a page does not cancel the answer for whoever opens it again', async () => {
    const fn = jest.fn((_u: unknown, init?: RequestInit) => new Promise<Response>((resolve, reject) => {
      init?.signal?.addEventListener('abort', () => reject(new Error('aborted')));
      setTimeout(() => resolve(ok(7)), 5);
    })) as unknown as typeof fetch;
    const first = new AbortController();
    void fetchStoreDetails(7, 'us', 'english', { fetchFn: fn, signal: first.signal });
    first.abort();
    expect(await fetchStoreDetails(7, 'us', 'english', { fetchFn: fn, signal: new AbortController().signal })).not.toBeNull();
    const live = new AbortController();
    void fetchLiveGame(7, 'us', 'english', { fetchFn: fn, signal: live.signal });
    live.abort();
    expect((await fetchLiveGame(7, 'us', 'english', { fetchFn: fn })).kind).toBe('ok');
  });

  it('a failed fetch is retried on the next call; a success is memoized', async () => {
    let fail = true;
    const f = fakeFetch({ details: (id) => (fail ? res({}, false) : ok(id)) });
    expect(await fetchStoreDetails(7, 'us', 'english', { fetchFn: f.fn })).toBeNull();
    fail = false;
    expect(await fetchStoreDetails(7, 'us', 'english', { fetchFn: f.fn })).not.toBeNull();
    expect(await fetchStoreDetails(7, 'us', 'english', { fetchFn: f.fn })).not.toBeNull();
    expect(f.mock).toHaveBeenCalledTimes(2);
  });
});

describe('plainText', () => {
  it('plainText strips tags and decodes entities', () => {
    expect(plainText('Fast &amp; <b>fun</b><br>game')).toBe('Fast & fun game');
    expect(plainText('&quot;a&quot; &#39;b&#39; &lt;c&gt;&nbsp;d')).toBe('"a" \'b\' <c> d');
  });
});

describe('reviews and Steam Deck of a live game', () => {
  const live = (item: Json) => {
    const f = fakeFetch({ details: (id) => res({ [id]: { success: true, data: detail(id, { recommendations: { total: 7 } }) } }), items: () => res(itemsBody([item])) });
    return fetchLiveGame(5, 'us', 'english', { fetchFn: f.fn }).then((out) => ({ out, f }));
  };
  it('come with the tags, without another request', async () => {
    const { out, f } = await live({ appid: 5, tagids: [1], reviews: { summary_filtered: { review_count: 1200, percent_positive: 96 } }, platforms: { steam_deck_compat_category: 2 } });
    expect(out).toMatchObject({ kind: 'ok', game: { reviewCount: 1200, positive: 96, deck: 2 } });
    expect(f.calls.filter((u) => u.includes('GetItems'))).toHaveLength(1);
  });
  it('without them the count of the details stays', async () => {
    const { out } = await live({ appid: 5, tagids: [1] });
    expect(out).toMatchObject({ kind: 'ok', game: { reviewCount: 7 } });
    expect((out as { game: object }).game).not.toHaveProperty('positive');
    expect((out as { game: object }).game).not.toHaveProperty('deck');
  });
});
