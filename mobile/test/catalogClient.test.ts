import { CatalogFormatError, fetchFresh, loadCached } from '../src/data/catalogClient';
import { catalog, fakeFetch, game, memoryStore, pricesEs, pricesUs } from './helpers';

test('fetchFresh returns and caches catalog and region prices', async () => {
  const store = memoryStore();
  const d = await fetchFresh(fakeFetch({ '/catalog.json': catalog, '/prices/es.json': pricesEs }), store, 'es');
  expect(d).toMatchObject({ region: 'es', fromCache: false });
  expect(await loadCached(store, 'es')).toMatchObject({ region: 'es', fromCache: true });
});
test('missing region file falls back to us prices', async () => {
  const d = await fetchFresh(fakeFetch({ '/catalog.json': catalog, '/prices/us.json': pricesUs }), memoryStore(), 'es');
  expect(d.region).toBe('us');
  expect(d.prices.currency).toBe('USD');
});
test('unknown catalog version is rejected', async () => {
  await expect(fetchFresh(fakeFetch({ '/catalog.json': { ...catalog, version: 2 }, '/prices/es.json': pricesEs }), memoryStore(), 'es'))
    .rejects.toBeInstanceOf(CatalogFormatError);
});
test('corrupted cache is discarded', async () => {
  const store = memoryStore({ 'catalog:v1': '{bad', 'prices:v1:es': JSON.stringify(pricesEs) });
  expect(await loadCached(store, 'es')).toBeNull();
  expect(await store.getItem('catalog:v1')).toBeNull();
});
test('cache write failure still returns fresh data and leaves no partial cache', async () => {
  const inner = memoryStore();
  const store = { ...inner, setItem: jest.fn().mockRejectedValue(new Error('quota')) };
  const d = await fetchFresh(fakeFetch({ '/catalog.json': catalog, '/prices/es.json': pricesEs }), store, 'es');
  expect(d).toMatchObject({ region: 'es', fromCache: false });
  expect(await store.getItem('catalog:v1')).toBeNull();
  expect(await store.getItem('prices:v1:es')).toBeNull();
});
test('a request that never answers is aborted after 20 s and surfaces as an error', async () => {
  jest.useFakeTimers();
  try {
    const signals: AbortSignal[] = [];
    const hanging = ((_url: string, init?: RequestInit) => {
      signals.push(init!.signal!);
      return new Promise<Response>(() => {});
    }) as typeof fetch;
    const result = fetchFresh(hanging, memoryStore(), 'es');
    const settled = jest.fn();
    result.catch(settled);
    await jest.advanceTimersByTimeAsync(19_999);
    expect(settled).not.toHaveBeenCalled();
    await jest.advanceTimersByTimeAsync(1);
    await expect(result).rejects.toThrow(/timed out/);
    expect(signals[0].aborted).toBe(true);
  } finally {
    jest.useRealTimers();
  }
});
test('the timeout is injectable and cleared once the response arrives', async () => {
  jest.useFakeTimers();
  try {
    const d = await fetchFresh(fakeFetch({ '/catalog.json': catalog, '/prices/es.json': pricesEs }), memoryStore(), 'es', undefined, 50);
    expect(d.region).toBe('es');
    expect(jest.getTimerCount()).toBe(0);
    const slow = ((_url: string) => new Promise<Response>(() => {})) as typeof fetch;
    const result = fetchFresh(slow, memoryStore(), 'es', undefined, 50);
    result.catch(() => {});
    await jest.advanceTimersByTimeAsync(50);
    await expect(result).rejects.toThrow(/timed out/);
  } finally {
    jest.useRealTimers();
  }
});
test('games of a catalog published without tags get an empty tag list, fresh and cached', async () => {
  const tagless = { ...catalog, games: [1, 2].map((appid) => { const { tags: _tags, ...rest } = game({ appid }); return rest; }) };
  const store = memoryStore();
  const fresh = await fetchFresh(fakeFetch({ '/catalog.json': tagless, '/prices/es.json': pricesEs }), store, 'es');
  expect(fresh.catalog.games.length).toBeGreaterThan(0);
  expect(fresh.catalog.games.every((g) => Array.isArray(g.tags))).toBe(true);
  const cached = await loadCached(store, 'es');
  expect(cached!.catalog.games.every((g) => Array.isArray(g.tags))).toBe(true);
});
test('catalog without likes reads 0 for every game, and likes are kept when present', async () => {
  const old = { ...catalog, games: [1, 2].map((appid) => { const { likes: _likes, ...rest } = game({ appid }); return rest; }) };
  const store = memoryStore();
  const fresh = await fetchFresh(fakeFetch({ '/catalog.json': old, '/prices/es.json': pricesEs }), store, 'es');
  expect(fresh.catalog.games.map((g) => g.likes)).toEqual([0, 0]);
  expect((await loadCached(store, 'es'))!.catalog.games.map((g) => g.likes)).toEqual([0, 0]);
  const liked = { ...catalog, games: [game({ appid: 1, likes: 7 })] };
  const kept = await fetchFresh(fakeFetch({ '/catalog.json': liked, '/prices/es.json': pricesEs }), memoryStore(), 'es');
  expect(kept.catalog.games[0].likes).toBe(7);
});

test('catalog without comments reads 0 for every game, and comments are kept when present', async () => {
  const old = { ...catalog, games: [1, 2].map((appid) => { const { comments: _c, ...rest } = game({ appid }); return rest; }) };
  const fresh = await fetchFresh(fakeFetch({ '/catalog.json': old, '/prices/es.json': pricesEs }), memoryStore(), 'es');
  expect(fresh.catalog.games.map((g) => g.comments)).toEqual([0, 0]);
  const withC = { ...catalog, games: [game({ appid: 1, comments: 4 })] };
  const kept = await fetchFresh(fakeFetch({ '/catalog.json': withC, '/prices/es.json': pricesEs }), memoryStore(), 'es');
  expect(kept.catalog.games[0].comments).toBe(4);
});
