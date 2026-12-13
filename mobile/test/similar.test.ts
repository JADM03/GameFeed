import { similarGames, type SimilarOrigin } from '../src/feed/similar';
import { game, prices as priceMap } from './helpers';
import { seeded } from './fixtures';

const T = (n: number) => Array.from({ length: n }, (_, i) => `t${i}`);
const origin = (over: Partial<SimilarOrigin> = {}): SimilarOrigin => ({ appid: 1, tags: ['a', 'b', 'c', 'd'], genres: [], ...over });
const p = (...ids: number[]) => priceMap(Object.fromEntries(ids.map((i) => [i, { initial: 1, final: 1, discountPercent: 0, formatted: '' }])));
const run = (over: Record<string, unknown>) => similarGames({
  origins: [origin()], games: [], prices: p(1, 2, 3, 4, 5, 6, 7, 8), platform: 'native', hidden: [], exclude: new Set(), rng: seeded(1), ...over,
} as Parameters<typeof similarGames>[0]);

test('ranks by weighted tag overlap', () => {
  const games = [
    game({ appid: 2, tags: ['d', 'c', 'x'] }),       // 1/3 + 1/4
    game({ appid: 3, tags: ['a', 'x', 'y'] }),       // 1
    game({ appid: 4, tags: ['a', 'b', 'x'] }),       // 1.5
    game({ appid: 5, tags: ['x', 'y', 'z'] }),       // 0
  ];
  expect(run({ games }).map((g) => g.appid)).toEqual([4, 3, 2]);
});

test('falls back to genres when tags are few', () => {
  const games = [game({ appid: 2, tags: [], genres: ['RPG'] }), game({ appid: 3, tags: [], genres: ['Puzzle'] })];
  const r = run({ origins: [origin({ tags: [], genres: ['RPG'] })], games });
  expect(r.map((g) => g.appid)).toEqual([2]);
  const r2 = run({ origins: [origin({ tags: T(5), genres: ['RPG'] })], games: [game({ appid: 2, tags: ['q'], genres: ['RPG'] })] });
  expect(r2).toEqual([]); // the origin has enough tags, so its genres do not count
  const r3 = run({ origins: [origin({ tags: ['a'], genres: ['RPG'] })], games: [game({ appid: 2, tags: ['q'], genres: ['RPG'] })] });
  expect(r3.map((g) => g.appid)).toEqual([2]);
});

test('excludes hidden, excluded, ineligible games and the origins', () => {
  const t = ['a', 'b', 'c'];
  const games = [1, 2, 3, 4, 5, 9].map((appid) => game({ appid, tags: t }));
  const r = run({ games, hidden: [2], exclude: new Set([3]), prices: p(1, 2, 3, 4, 5) });
  expect(r.map((g) => g.appid).sort()).toEqual([4, 5]);
});

test('returns nothing for an origin without tags or genres', () => {
  expect(run({ origins: [origin({ tags: [], genres: [] })], games: [game({ appid: 2, tags: [], genres: [] })] })).toEqual([]);
});

test('sums over several origins', () => {
  const games = [game({ appid: 2, tags: ['a', 'b', 'c'] }), game({ appid: 3, tags: ['a', 'b', 'c', 'x', 'y'] })];
  const r = run({ origins: [origin({ appid: 1, tags: ['a', 'b', 'c'] }), origin({ appid: 8, tags: ['x', 'y', 'z'] })], games });
  expect(r.map((g) => g.appid)).toEqual([3, 2]);
});

test('shuffles only near-equal scores', () => {
  const top = game({ appid: 2, tags: ['a', 'b', 'c'] });          // 1.833 -> bucket 18
  const peers = [3, 4, 5, 6, 7].map((appid) => game({ appid, tags: ['a', 'x', 'y'] })); // 1 -> bucket 10
  const orders = new Set<string>();
  for (let s = 1; s <= 12; s++) {
    const r = run({ games: [...peers, top], rng: seeded(s) }).map((g) => g.appid);
    expect(r[0]).toBe(2);
    expect(r.slice(1).sort()).toEqual([3, 4, 5, 6, 7]);
    orders.add(r.join());
  }
  expect(orders.size).toBeGreaterThan(1);
  expect(run({ games: [...peers, top], rng: seeded(5) })).toEqual(run({ games: [...peers, top], rng: seeded(5) }));
});

test('games and origins without tags (an older catalog) do not break the ranking', () => {
  const old = { ...game({ appid: 2, genres: ['RPG'] }), tags: undefined } as unknown as ReturnType<typeof game>;
  const r = run({ origins: [{ appid: 1, tags: undefined, genres: ['RPG'] } as unknown as SimilarOrigin], games: [old] });
  expect(r.map((g) => g.appid)).toEqual([2]);
});
