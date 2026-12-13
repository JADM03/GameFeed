import { clearSearchMemo, searchStoreMemo } from '../src/search/searchMemo';
import { searchStore, type StoreHit } from '../src/steam/storeApi';

jest.mock('../src/steam/storeApi', () => ({ ...jest.requireActual('../src/steam/storeApi'), searchStore: jest.fn() }));
const search = searchStore as jest.MockedFunction<typeof searchStore>;
const hit = (appid: number): StoreHit => ({ appid, name: `G${appid}`, image: '', price: null, currency: null, tags: [], free: false });

beforeEach(() => { search.mockReset(); clearSearchMemo(); });

test('the same term and region share one request, in flight and after it finished', async () => {
  let answer!: (h: StoreHit[]) => void;
  search.mockReturnValue(new Promise<StoreHit[]>((r) => { answer = r; }));
  const a = searchStoreMemo('hades', 'us', 'english');
  const b = searchStoreMemo('hades', 'us', 'english');
  answer([hit(1)]);
  expect(await a).toEqual([hit(1)]);
  expect(await b).toEqual([hit(1)]);
  expect(await searchStoreMemo('hades', 'us', 'english')).toEqual([hit(1)]);
  expect(search).toHaveBeenCalledTimes(1);
  await searchStoreMemo('hades', 'es', 'english').catch(() => {});
  await searchStoreMemo('hades 2', 'us', 'english').catch(() => {});
  expect(search).toHaveBeenCalledTimes(3);
});

test('empty answers and failures are not remembered', async () => {
  search.mockResolvedValueOnce([]).mockRejectedValueOnce(new Error('offline')).mockResolvedValue([hit(2)]);
  expect(await searchStoreMemo('x1', 'us', 'english')).toEqual([]);
  await expect(searchStoreMemo('x1', 'us', 'english')).rejects.toThrow('offline');
  expect(await searchStoreMemo('x1', 'us', 'english')).toEqual([hit(2)]);
  expect(search).toHaveBeenCalledTimes(3);
});

test('one caller aborting does not cancel the shared request and gets nothing', async () => {
  let answer!: (h: StoreHit[]) => void;
  search.mockReturnValue(new Promise<StoreHit[]>((r) => { answer = r; }));
  const ctrl = new AbortController();
  const first = searchStoreMemo('hades', 'us', 'english', { signal: ctrl.signal });
  const second = searchStoreMemo('hades', 'us', 'english');
  ctrl.abort();
  expect(await first).toEqual([]);
  answer([hit(1)]);
  expect(await second).toEqual([hit(1)]);
  expect(search.mock.calls[0]![3]?.signal).toBeUndefined();
});
