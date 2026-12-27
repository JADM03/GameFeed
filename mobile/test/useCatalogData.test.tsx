import { act, renderHook, waitFor } from '@testing-library/react-native';
import { useCatalogData } from '../src/data/useCatalogData';
import { catalog, fakeFetch, memoryStore, pricesEs, pricesUs } from './helpers';

test('offline first launch shows error, retry recovers', async () => {
  let online = false;
  const ok = fakeFetch({ '/catalog.json': catalog, '/prices/es.json': pricesEs });
  const fetchFn = ((...a: Parameters<typeof fetch>) => online ? ok(...a) : Promise.reject(new TypeError('Network request failed'))) as typeof fetch;
  const { result } = await renderHook(() => useCatalogData('es', { fetchFn, store: memoryStore() }));
  await waitFor(() => expect(result.current.status).toBe('error'));
  online = true;
  await act(async () => { result.current.retry(); });
  await waitFor(() => expect(result.current.status).toBe('ready'));
});
test('offline with cache opens from cache and stays ready after the fetch fails', async () => {
  const store = memoryStore({ 'catalog:v1': JSON.stringify(catalog), 'prices:v1:es': JSON.stringify(pricesEs) });
  const fetchFn = jest.fn(() => Promise.reject(new TypeError('offline')));
  const { result } = await renderHook(() => useCatalogData('es', { fetchFn: fetchFn as unknown as typeof fetch, store }));
  await waitFor(() => expect(fetchFn).toHaveBeenCalled());
  await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
  expect(result.current.status).toBe('ready');
  expect(result.current.status === 'ready' && result.current.data.catalog).toEqual(catalog);
});
test('region change resets to loading and loads the new region', async () => {
  const base = fakeFetch({ '/catalog.json': catalog, '/prices/es.json': pricesEs, '/prices/us.json': pricesUs });
  let release: () => void = () => {};
  const gate = new Promise<void>((r) => { release = r; });
  let gated = false;
  const fetchFn = (async (...a: Parameters<typeof fetch>) => { if (gated) await gate; return base(...a); }) as typeof fetch;
  const store = memoryStore();
  const { result, rerender } = await renderHook(
    ({ region }: { region: 'es' | 'us' }) => useCatalogData(region, { fetchFn, store }),
    { initialProps: { region: 'es' as 'es' | 'us' } },
  );
  await waitFor(() => expect(result.current.status).toBe('ready'));
  gated = true;
  await rerender({ region: 'us' });
  expect(result.current.status).toBe('loading');
  await act(async () => { release(); });
  await waitFor(() => expect(result.current.status).toBe('ready'));
  expect(result.current.status === 'ready' && result.current.data.region).toBe('us');
});
test('a first launch whose request never answers ends in the error state after the timeout', async () => {
  jest.useFakeTimers();
  try {
    const fetchFn = (() => new Promise<Response>(() => {})) as typeof fetch;
    const { result } = await renderHook(() => useCatalogData('es', { fetchFn, store: memoryStore() }));
    expect(result.current.status).toBe('loading');
    await act(async () => { await jest.advanceTimersByTimeAsync(20_000); });
    expect(result.current.status).toBe('error');
  } finally {
    jest.useRealTimers();
  }
});
test('a start with an up-to-date cache downloads only the version and shows the cached data once', async () => {
  const store = memoryStore({ 'catalog:v1': JSON.stringify(catalog), 'prices:v1:es': JSON.stringify(pricesEs) });
  const version = { version: 1, catalog: catalog.generatedAt, prices: { es: pricesEs.generatedAt } };
  const fetchFn = jest.fn(fakeFetch({ '/version.json': version, '/catalog.json': catalog, '/prices/es.json': pricesEs }));
  const seen = new Set<unknown>();
  const { result } = await renderHook(() => {
    const s = useCatalogData('es', { fetchFn: fetchFn as unknown as typeof fetch, store });
    if (s.status === 'ready') seen.add(s.data);
    return s;
  });
  await waitFor(() => expect(fetchFn).toHaveBeenCalled());
  await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
  expect(fetchFn.mock.calls.map(([u]) => String(u).split('/').pop())).toEqual(['version.json']);
  expect(result.current.status).toBe('ready');
  expect(result.current.refreshFailed).toBe(false);
  expect(seen.size).toBe(1);
});
