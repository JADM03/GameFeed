import { act, renderHook } from '@testing-library/react-native';
import type { StoreHit } from '../src/steam/storeApi';
import { useStoreSearch } from '../src/search/useStoreSearch';

const hit = (appid: number, name = `Game ${appid}`): StoreHit => ({ appid, name, image: '', price: null, currency: null, tags: [], free: false });
const none: ReadonlySet<number> = new Set();

beforeEach(() => jest.useFakeTimers());
afterEach(() => jest.useRealTimers());

async function setup(search: jest.Mock, ids: ReadonlySet<number> = none, initial = '') {
  return await renderHook(({ q }: { q: string }) => useStoreSearch(q, ids, 'us', 'en', { search }), { initialProps: { q: initial } });
}

test('waits for a 300 ms pause and 2 characters', async () => {
  const search = jest.fn().mockResolvedValue([hit(1)]);
  const { result, rerender } = await setup(search);
  await rerender({ q: 'h' });
  await act(async () => { jest.advanceTimersByTime(1000); });
  expect(search).not.toHaveBeenCalled();
  await rerender({ q: ' h ' });
  await act(async () => { jest.advanceTimersByTime(1000); });
  expect(search).not.toHaveBeenCalled();
  await rerender({ q: 'ha' });
  await act(async () => { jest.advanceTimersByTime(299); });
  expect(search).not.toHaveBeenCalled();
  await rerender({ q: 'had' });
  await act(async () => { jest.advanceTimersByTime(299); });
  expect(search).not.toHaveBeenCalled();
  await act(async () => { jest.advanceTimersByTime(1); });
  expect(search).toHaveBeenCalledTimes(1);
  expect(search.mock.calls[0].slice(0, 3)).toEqual(['had', 'us', 'english']);
  expect(result.current.hits.map((h) => h.appid)).toEqual([1]);
  expect(result.current.loading).toBe(false);
});

test('drops a stale store response', async () => {
  let resolveOld!: (h: StoreHit[]) => void;
  const search = jest.fn()
    .mockImplementationOnce(() => new Promise<StoreHit[]>((r) => { resolveOld = r; }))
    .mockResolvedValueOnce([hit(2, 'Hades')]);
  const { result, rerender } = await setup(search);
  await rerender({ q: 'ha' });
  await act(async () => { jest.advanceTimersByTime(300); });
  await rerender({ q: 'hades' });
  await act(async () => { jest.advanceTimersByTime(300); });
  expect(result.current.hits.map((h) => h.appid)).toEqual([2]);
  await act(async () => { resolveOld([hit(1, 'Ha old')]); });
  expect(result.current.hits.map((h) => h.appid)).toEqual([2]);
  expect(search.mock.calls[0][3].signal.aborted).toBe(true);
});

test('removes catalog duplicates', async () => {
  const search = jest.fn().mockResolvedValue([hit(1), hit(2), hit(3)]);
  const { result, rerender } = await setup(search, new Set([2]));
  await rerender({ q: 'game' });
  await act(async () => { jest.advanceTimersByTime(300); });
  expect(result.current.hits.map((h) => h.appid)).toEqual([1, 3]);
});

test('errors leave no hits', async () => {
  const search = jest.fn().mockRejectedValue(new Error('boom'));
  const { result, rerender } = await setup(search);
  await rerender({ q: 'game' });
  await act(async () => { jest.advanceTimersByTime(300); });
  expect(result.current.hits).toEqual([]);
  expect(result.current.loading).toBe(false);
});

test('clears hits when the query becomes too short', async () => {
  const search = jest.fn().mockResolvedValue([hit(1)]);
  const { result, rerender } = await setup(search);
  await rerender({ q: 'game' });
  await act(async () => { jest.advanceTimersByTime(300); });
  expect(result.current.hits).toHaveLength(1);
  await rerender({ q: 'g' });
  expect(result.current.hits).toEqual([]);
});

test('the previous term keeps its hits while the new term loads, and only the new ones show once they arrive', async () => {
  let answerNew!: (h: StoreHit[]) => void;
  const search = jest.fn()
    .mockResolvedValueOnce([hit(1, 'Hades')])
    .mockImplementationOnce(() => new Promise<StoreHit[]>((r) => { answerNew = r; }));
  const { result, rerender } = await setup(search);
  await rerender({ q: 'hade' });
  await act(async () => { jest.advanceTimersByTime(300); });
  expect(result.current.hits.map((h) => h.appid)).toEqual([1]);
  await rerender({ q: 'hades 2' });
  expect(result.current.hits.map((h) => h.appid)).toEqual([1]);
  expect(result.current.loading).toBe(true);
  await act(async () => { jest.advanceTimersByTime(300); });
  expect(result.current.hits.map((h) => h.appid)).toEqual([1]);
  await act(async () => { answerNew([hit(2, 'Hades II')]); });
  expect(result.current.hits.map((h) => h.appid)).toEqual([2]);
  expect(result.current.loading).toBe(false);
});

test('hits of an older term do not come back after the query was cleared', async () => {
  const search = jest.fn().mockResolvedValue([hit(1)]);
  const { result, rerender } = await setup(search);
  await rerender({ q: 'hade' });
  await act(async () => { jest.advanceTimersByTime(300); });
  await rerender({ q: '' });
  await rerender({ q: 'zz' });
  expect(result.current.hits).toEqual([]);
});
