import { act, renderHook } from '@testing-library/react-native';
import type { CatalogData } from '../src/data/catalogClient';
import type { Platform } from '../src/feed/eligibility';
import type { FeedFilter } from '../src/feed/filters';
import { FEED_CONFIG } from '../src/feed/config';
import { buildDiscoverBatch } from '../src/feed/discover';
import { applySignal, emptyProfile, scoreGame } from '../src/feed/profile';
import { useFeed } from '../src/feed/useFeed';
import { catalog, prices, seeded } from './fixtures';

const data: CatalogData = { catalog: { version: 1, generatedAt: '', games: catalog }, prices, region: 'us', fromCache: false };
type Props = Parameters<typeof useFeed>[0];

test('useFeed loads a batch, appends without duplicates and resets on filter change', async () => {
  const { result, rerender } = await renderHook((p: Props) => useFeed(p), { initialProps: { data, profile: emptyProfile(), filter: { kind: 'all' } as FeedFilter, platform: 'native' as Platform, rng: seeded(1) } });
  expect(result.current.items).toHaveLength(20);
  await act(async () => result.current.loadMore());
  expect(new Set(result.current.items.map(g => g.appid)).size).toBe(40);
  await rerender({ data, profile: emptyProfile(), filter: { kind: 'upcoming' }, platform: 'native', rng: seeded(1) });
  expect(result.current.items.every(g => g.comingSoon)).toBe(true);
});

test('profile changes and re-renders keep visible items; only later batches use the new profile', async () => {
  const initialProps: Props = { data, profile: emptyProfile(), filter: { kind: 'all' }, platform: 'native', rng: seeded(2) };
  const { result, rerender } = await renderHook((p: Props) => useFeed(p), { initialProps });
  const first = result.current.items;
  let profile = emptyProfile();
  for (let i = 0; i < 10; i++) profile = applySignal(profile, 'complete', ['RPG']);
  await rerender({ ...initialProps, profile, filter: { kind: 'all' } });
  expect(result.current.items).toBe(first);
  await act(async () => result.current.loadMore());
  expect(result.current.items.slice(0, 20)).toEqual(first);
  const next = result.current.items.slice(20);
  expect(next.filter((g) => g.genres.includes('RPG')).length).toBeGreaterThan(10);
});

test('an empty feed is rebuilt when new data arrives', async () => {
  const empty: CatalogData = { ...data, catalog: { ...data.catalog, games: [] } };
  const initialProps: Props = { data: empty, profile: emptyProfile(), filter: { kind: 'all' }, platform: 'native', rng: seeded(3) };
  const { result, rerender } = await renderHook((p: Props) => useFeed(p), { initialProps });
  expect(result.current.items).toHaveLength(0);
  await rerender({ ...initialProps, data });
  expect(result.current.items).toHaveLength(20);
  const shown = result.current.items;
  await rerender({ ...initialProps, data: { ...data, fromCache: true } });
  expect(result.current.items).toBe(shown);
});

test('the discover source builds batches with buildDiscoverBatch and loads more', async () => {
  const profile = applySignal(applySignal(emptyProfile(), 'interested', ['RPG']), 'notInterested', ['Action']);
  const props: Props = { data, profile, filter: { kind: 'all' }, platform: 'native', rng: seeded(4), source: 'discover' };
  const { result } = await renderHook((p: Props) => useFeed(p), { initialProps: props });
  const expected = buildDiscoverBatch({ games: catalog, prices, profile, platform: 'native', shown: [], rng: seeded(4), size: FEED_CONFIG.batchSize });
  expect(expected.length).toBeGreaterThan(0);
  expect(result.current.items.map((g) => g.appid)).toEqual(expected.map((g) => g.appid));
  expect(result.current.items.every((g) => scoreGame(profile, g) <= 0)).toBe(true);
  const shown = result.current.items.length;
  let added = false;
  await act(async () => { added = result.current.loadMore(); });
  const all = result.current.items.map((g) => g.appid);
  expect(new Set(all).size).toBe(all.length);
  expect(added).toBe(all.length > shown);
  await act(async () => { while (result.current.loadMore()); });
  expect(result.current.loadMore()).toBe(false);
});

test("source 'search' opens with the leading entries, then similar games in batches of 20 until they run out", async () => {
  const origin = catalog.find((g) => g.genres.includes('RPG'))!;
  const stub = { kind: 'store' as const, appid: 9001, name: 'Store', headerImage: '', tags: [] };
  const args = { data, profile: emptyProfile(), filter: { kind: 'all' } as FeedFilter, platform: 'native' as Platform, rng: seeded(3), source: 'search' as const,
    search: { leading: [stub, origin], origins: [{ appid: origin.appid, tags: [], genres: origin.genres }] } };
  const { result } = await renderHook(() => useFeed(args));
  expect(result.current.items.slice(0, 2)).toEqual([stub, origin]);
  // 50 RPG games, one of them is the origin.
  expect(result.current.items).toHaveLength(2 + 20);
  await act(async () => { expect(result.current.loadMore()).toBe(true); });
  expect(result.current.items).toHaveLength(2 + 40);
  await act(async () => { expect(result.current.loadMore()).toBe(true); });
  expect(result.current.items).toHaveLength(2 + 49);
  await act(async () => { expect(result.current.loadMore()).toBe(false); });
  expect(new Set(result.current.items.map((e) => e.appid)).size).toBe(result.current.items.length);
});
