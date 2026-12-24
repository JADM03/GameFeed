import type { CatalogGame, PriceEntry } from '@shared/catalog';
import { isEligible, isOnSale } from '../src/feed/eligibility';
import { emptyProfile } from '../src/feed/profile';
import { isNewRelease } from '../src/feed/filters';
import { FEED_CONFIG } from '../src/feed/config';
import { buildBatch, forYouScore, likeBoost } from '../src/feed/ranking';
import { base, catalog, coldCatalog, prices, seeded } from './fixtures';
import { game, prices as priceMap } from './helpers';

const SEEDS = Array.from({ length: 25 }, (_, k) => k + 1);
const warmProfile = { ...emptyProfile(), weights: { RPG: 5 }, signalCount: 20 };

test('cold start: 40/40/20 mix plus 2 unreviewed', () => {
  const b = buildBatch({ ...base, rng: seeded(42), profile: emptyProfile(), games: coldCatalog });
  expect(b).toHaveLength(20);
  expect(b.filter(g => g.quality === 'new-unreviewed')).toHaveLength(2);
  const ok = b.filter(g => g.quality === 'ok');
  expect(ok.filter(g => g.groups.includes('new'))).toHaveLength(7);
  expect(ok.filter(g => isOnSale(g, prices))).toHaveLength(7);
  expect(ok.filter(g => g.comingSoon)).toHaveLength(4);
});
test('warm: exploits liked genre, keeps exploration and unreviewed quota', () => {
  const b = buildBatch({ ...base, rng: seeded(42), profile: warmProfile });
  expect(b.filter(g => g.genres.includes('RPG'))).toHaveLength(16);
  expect(b.filter(g => g.quality === 'ok' && !g.genres.includes('RPG'))).toHaveLength(2);
  expect(b.filter(g => g.quality === 'new-unreviewed')).toHaveLength(2);
});
test('genre filter keeps only that genre', () => {
  const b = buildBatch({ ...base, rng: seeded(42), filter: { kind: 'genre', genre: 'RPG' } });
  expect(b.length).toBeGreaterThan(0);
  expect(b.every(g => g.genres.includes('RPG'))).toBe(true);
});
test('no duplicates, nothing ineligible, nothing already shown while fresh remain', () => {
  const shown = catalog.slice(0, 40).map(g => g.appid);
  const b = buildBatch({ ...base, rng: seeded(42), shown });
  expect(new Set(b.map(g => g.appid)).size).toBe(b.length);
  expect(b.some(g => shown.includes(g.appid))).toBe(false);
  expect(b.every(g => isEligible(g, prices, 'native'))).toBe(true);
});
test('everything seen: recycles instead of ending', () => {
  const few = catalog.slice(0, 5);
  const profile = { ...emptyProfile(), seen: few.map(g => g.appid) };
  expect(buildBatch({ ...base, rng: seeded(42), games: few, profile, shown: few.map(g => g.appid) })).toHaveLength(5);
});
test('filter with no matches returns an empty batch', () => {
  expect(buildBatch({ ...base, rng: seeded(42), filter: { kind: 'genre', genre: 'Racing' } })).toEqual([]);
});

test('warm: explore falls back to released unreviewed "new" games when no ok one is cold', () => {
  // No ok 'new' game scores <= 0 here: the only cold 'new' candidates are unreviewed.
  const games = catalog.filter(g => g.genres.includes('RPG') || g.quality === 'new-unreviewed' || isOnSale(g, prices));
  for (const k of SEEDS) {
    const b = buildBatch({ ...base, rng: seeded(k), games, profile: warmProfile });
    expect(b).toHaveLength(20);
    expect(b.filter(g => g.genres.includes('RPG'))).toHaveLength(16);
    // 2 from the reserved quota + 2 exploration slots.
    expect(b.filter(g => g.quality === 'new-unreviewed')).toHaveLength(4);
  }
});
test('warm: exploration prefers the "new" group', () => {
  for (const k of SEEDS) {
    const b = buildBatch({ ...base, rng: seeded(k), profile: warmProfile });
    const explore = b.filter(g => g.quality === 'ok' && !g.genres.includes('RPG'));
    expect(explore).toHaveLength(2);
    expect(explore.every(g => g.groups.includes('new'))).toBe(true);
  }
});
test('explore and unreviewed games are spread through the batch', () => {
  for (const k of SEEDS) {
    const b = buildBatch({ ...base, rng: seeded(k), profile: warmProfile });
    const positions = b.flatMap((g, i) => (g.genres.includes('RPG') ? [] : [i]));
    expect(positions).toEqual([4, 8, 12, 16]);
  }
  for (const k of SEEDS) {
    const b = buildBatch({ ...base, rng: seeded(k), games: coldCatalog });
    const positions = b.flatMap((g, i) => (g.quality === 'new-unreviewed' ? [i] : []));
    expect(positions).toEqual([6, 13]);
  }
});
test('recycling uses seen games before shown ones, oldest seen first', () => {
  const games = catalog.slice(0, 40);
  const ids = games.map(g => g.appid);
  const shown = ids.slice(0, 10);
  const seen = ids.slice(10).reverse(); // oldest first: ids[39] ... ids[10]
  const many = buildBatch({ ...base, rng: seeded(7), games, profile: { ...emptyProfile(), seen }, shown });
  expect(many.map(g => g.appid).sort()).toEqual(seen.slice(0, 20).sort());

  const some = games.slice(0, 25);
  const seenSome = ids.slice(10, 25).reverse();
  const b = buildBatch({ ...base, rng: seeded(7), games: some, profile: { ...emptyProfile(), seen: seenSome }, shown });
  expect(b.map(g => g.appid).sort()).toEqual([...seenSome, ...shown.slice(0, 5)].sort());
});
test('the first game of a batch is never the last one shown', () => {
  const few = catalog.slice(0, 5);
  const shown = few.map(g => g.appid);
  for (const k of SEEDS) {
    const b = buildBatch({ ...base, rng: seeded(k), games: few, shown });
    expect(b).toHaveLength(5);
    expect(b[0].appid).not.toBe(shown[shown.length - 1]);
  }
});
test('recycled ok games are preferred over unreviewed ones beyond their quota', () => {
  const indie = (appid: number, quality: CatalogGame['quality']) =>
    game({ appid, genres: ['Indie'], groups: ['new'], quality, trailer: { hls: `h${appid}`, mp4: `m${appid}`, thumbnail: 't' } });
  const unreviewed = Array.from({ length: 18 }, (_, i) => indie(6000 + i, 'new-unreviewed'));
  const freshOk = [indie(7000, 'ok'), indie(7001, 'ok')];
  const seenOk = Array.from({ length: 20 }, (_, i) => indie(7100 + i, 'ok'));
  const games = [...catalog, ...unreviewed, ...freshOk, ...seenOk];
  const entry: PriceEntry = { initial: 1000, final: 1000, discountPercent: 0, formatted: '10,00€' };
  const indiePrices = priceMap({ ...prices.prices, ...Object.fromEntries([...unreviewed, ...freshOk, ...seenOk].map(g => [g.appid, entry])) });
  const profile = { ...emptyProfile(), seen: seenOk.map(g => g.appid) };
  for (const k of SEEDS) {
    const b = buildBatch({ ...base, rng: seeded(k), games, prices: indiePrices, profile, filter: { kind: 'genre', genre: 'Indie' } });
    expect(b).toHaveLength(20);
    expect(b.filter(g => g.quality === 'new-unreviewed')).toHaveLength(2);
    expect(b.filter(g => freshOk.includes(g))).toHaveLength(2);
  }
});

/** Mirrors the live catalog: almost every released 'new' game is unreviewed, many 'new' games are unreleased. */
function liveShape(okNewCount: number) {
  const make = (start: number, count: number, o: Partial<CatalogGame>) => Array.from({ length: count }, (_, i) =>
    game({ appid: start + i, trailer: { hls: `h${start + i}`, thumbnail: 't' }, ...o }));
  const okNew = make(10000, okNewCount, { genres: ['Action'], groups: ['new'] });
  const staleNew = make(11000, 20, { genres: ['Action'], groups: ['new'], comingSoon: true });
  const unNew = make(12000, 60, { genres: ['Puzzle'], groups: ['new'], quality: 'new-unreviewed' });
  const sale = make(13000, 60, { genres: ['Action'], groups: ['sale'] });
  const upcoming = make(14000, 30, { genres: ['Action'], groups: ['upcoming'], comingSoon: true });
  const rpg = make(15000, 50, { genres: ['RPG'], groups: [] });
  const games = [...okNew, ...staleNew, ...unNew, ...sale, ...upcoming, ...rpg];
  const entry = (d: number): PriceEntry => ({ initial: 2000, final: 2000 - 20 * d, discountPercent: d, formatted: '20,00€' });
  const livePrices = priceMap(Object.fromEntries(games.filter(g => !g.comingSoon).map(g => [g.appid, entry(g.groups.includes('sale') ? 50 : 0)])));
  return { okNew, games, livePrices };
}

test('cold start with mostly unreviewed "new" games still fills the new share with released games, ok first', () => {
  const { okNew, games, livePrices } = liveShape(2);
  for (const k of SEEDS) {
    const b = buildBatch({ ...base, rng: seeded(k), games, prices: livePrices, profile: emptyProfile() });
    expect(b).toHaveLength(20);
    // 7 'new' slots (both ok ones + 5 unreviewed) plus the 2 reserved unreviewed slots.
    expect(b.filter(isNewRelease)).toHaveLength(9);
    expect(b.filter(g => g.quality === 'new-unreviewed')).toHaveLength(7);
    expect(okNew.every(g => b.includes(g))).toBe(true);
    // Unreleased games with a stale 'new' group only fill 'coming soon' slots.
    expect(b.filter(g => g.comingSoon)).toHaveLength(4);
    expect(b.filter(g => isOnSale(g, livePrices))).toHaveLength(7);
  }
});
test('warm exploration picks released "new" games, ok first, then unreviewed', () => {
  const { okNew, games, livePrices } = liveShape(1);
  for (const k of SEEDS) {
    const b = buildBatch({ ...base, rng: seeded(k), games, prices: livePrices, profile: warmProfile });
    expect(b).toHaveLength(20);
    const others = b.filter(g => !g.genres.includes('RPG'));
    expect(others).toHaveLength(4);
    expect(others.every(isNewRelease)).toBe(true);
    expect(b).toContain(okNew[0]);
    expect(b.filter(g => g.quality === 'new-unreviewed')).toHaveLength(3);
  }
});

test('hidden games never appear in a batch, even when filtered', () => {
  const hidden = catalog.filter((g) => g.genres.includes('RPG')).slice(0, 40).map((g) => g.appid);
  const profile = { ...emptyProfile(), hidden };
  for (const k of SEEDS) {
    const all = buildBatch({ ...base, rng: seeded(k), profile });
    expect(all.some((g) => hidden.includes(g.appid))).toBe(false);
    const rpg = buildBatch({ ...base, rng: seeded(k), profile, filter: { kind: 'genre', genre: 'RPG' } });
    expect(rpg.length).toBeGreaterThan(0);
    expect(rpg.some((g) => hidden.includes(g.appid))).toBe(false);
  }
  const allRpg = catalog.filter((g) => g.genres.includes('RPG')).map((g) => g.appid);
  expect(buildBatch({ ...base, profile: { ...emptyProfile(), hidden: allRpg }, filter: { kind: 'genre', genre: 'RPG' } })).toEqual([]);
});

describe('popular share', () => {
  const mk = (start: number, count: number, groups: CatalogGame['groups'], genres = ['Strategy']) =>
    Array.from({ length: count }, (_, i) => game({ appid: start + i, name: `Game ${start + i}`, genres, groups }));
  const priceFor = (games: ReturnType<typeof mk>) => priceMap(Object.fromEntries(games.map((g) => [g.appid, {
    initial: 2000, final: g.groups.includes('sale') ? 1000 : 2000, discountPercent: g.groups.includes('sale') ? 50 : 0, formatted: '20,00€',
  }])));
  const isPopularOnly = (g: { groups: string[] }) => g.groups.length === 1 && g.groups[0] === 'popular';
  const isPopularSale = (g: { groups: string[] }) => g.groups.includes('popular') && g.groups.includes('sale');
  const warm = { ...emptyProfile(), weights: { Strategy: 5 }, signalCount: 20 };

  const popularOnly = mk(9000, 30, ['popular']);
  const popularSale = mk(9500, 30, ['popular', 'sale']);
  const others = mk(9800, 30, ['new'], ['Action']);
  const mixed = [...popularOnly, ...popularSale, ...others];

  test('for you caps popular-only games at 20% of a batch with a warm profile that favours them', () => {
    const games = [...popularOnly, ...others];
    for (const seed of SEEDS) {
      const b = buildBatch({ ...base, games, prices: priceFor(games), rng: seeded(seed), profile: warm });
      expect(b).toHaveLength(20);
      expect(b.filter(isPopularOnly).length).toBeLessThanOrEqual(4);
    }
  });
  test('the popular category is not capped', () => {
    const b = buildBatch({ ...base, games: mixed, prices: priceFor(mixed), filter: { kind: 'popular' }, rng: seeded(3), profile: warm });
    expect(b.filter(isPopularOnly).length).toBeGreaterThan(4);
  });
  test('a game that is popular and on sale is not capped', () => {
    const counts = SEEDS.map((seed) => buildBatch({ ...base, games: mixed, prices: priceFor(mixed), rng: seeded(seed), profile: warm }).filter(isPopularSale).length);
    expect(Math.max(...counts)).toBeGreaterThan(4);
  });
  test('when too few other games exist, popular-only games complete the batch', () => {
    const games = [...mk(9800, 10, ['new'], ['Action']), ...mk(9000, 80, ['popular'])];
    const b = buildBatch({ ...base, games, prices: priceFor(games), rng: seeded(5), profile: warm });
    expect(b).toHaveLength(20);
  });
});

describe('like boost', () => {
  const profile = { ...emptyProfile(), weights: { RPG: 10 }, signalCount: 20 };
  test('likeBoost is 0 without likes, grows, and is capped', () => {
    expect(likeBoost(0)).toBe(0);
    expect(likeBoost(100)).toBeGreaterThan(likeBoost(10));
    expect(likeBoost(1e6)).toBeLessThanOrEqual(FEED_CONFIG.likeBoostMax);
    expect(likeBoost(1e12)).toBe(FEED_CONFIG.likeBoostMax);
  });
  test('a liked game outranks an equal one without likes', () => {
    const a = game({ appid: 1, genres: ['RPG'], likes: 50 });
    const b = game({ appid: 2, genres: ['RPG'], likes: 0 });
    expect(forYouScore(profile, a)).toBeGreaterThan(forYouScore(profile, b));
  });
  test('likes never beat a strong taste', () => {
    const a = game({ appid: 1, genres: ['RPG'], likes: 0 });
    const b = game({ appid: 2, genres: ['Puzzle'], likes: 1e6 });
    expect(forYouScore(profile, a)).toBeGreaterThan(forYouScore(profile, b));
  });
});

describe('hidden gems in For you', () => {
  const gems = Array.from({ length: 10 }, (_, i) => game({ appid: 9000 + i, name: `Gem ${i}`, isFree: true, groups: ['popular'], genres: [i < 4 ? 'RPG' : 'Racing'], reviewCount: 300, positive: 95 }));
  const isOne = (g: CatalogGame) => g.appid >= 9000;
  const run = (seed: number, over: object = {}) => buildBatch({ ...base, rng: seeded(seed), games: [...catalog, ...gems], ...over });

  test('three of every twenty are gems, with and without a learned taste', () => {
    for (const k of SEEDS) {
      for (const profile of [emptyProfile(), warmProfile]) {
        const b = run(k, { profile });
        expect(b).toHaveLength(20);
        expect(new Set(b.map((g) => g.appid)).size).toBe(20);
        expect(b.filter(isOne).length).toBeGreaterThanOrEqual(3);
        expect(b.filter((g) => g.quality === 'new-unreviewed').length).toBeGreaterThanOrEqual(2);
      }
    }
  });
  test('the ones closest to your taste go first', () => {
    for (const k of SEEDS) expect(run(k, { profile: warmProfile }).filter((g) => isOne(g) && g.genres.includes('RPG')).length).toBeGreaterThanOrEqual(3);
  });
  test('a gem already seen does not take a reserved place', () => {
    const profile = { ...warmProfile, seen: gems.map((g) => g.appid) };
    for (const k of SEEDS) expect(run(k, { profile }).filter(isOne)).toHaveLength(0);
  });
  test('few gems: the rest of the batch is filled as before', () => {
    const b = run(1, { games: [...catalog, gems[0]], profile: warmProfile });
    expect(b).toHaveLength(20);
    expect(b.filter(isOne)).toHaveLength(1);
    expect(buildBatch({ ...base, rng: seeded(1), games: [gems[0]], profile: emptyProfile() })).toEqual([gems[0]]);
  });
  test('a category reserves nothing', () => {
    for (const k of SEEDS) expect(run(k, { filter: { kind: 'new' } }).some(isOne)).toBe(false);
  });
});
