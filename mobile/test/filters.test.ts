import { isGem, matchesFilter, filterKey, buildChips, buildCategories, parseFilterKey, isNewRelease } from '../src/feed/filters';
import { game, prices } from './helpers';

const p = prices({});

test('matchesFilter by kind', () => {
  const g = game({ appid: 1, genres: ['RPG', 'Indie'], groups: ['new'] });
  expect(matchesFilter(g, { kind: 'genre', genre: 'RPG' }, p)).toBe(true);
  expect(matchesFilter(g, { kind: 'genre', genre: 'Action' }, p)).toBe(false);
  expect(matchesFilter(g, { kind: 'new' }, p)).toBe(true);
  expect(matchesFilter(g, { kind: 'upcoming' }, p)).toBe(false);
  expect(matchesFilter(g, { kind: 'all' }, p)).toBe(true);
});
test('buildChips: fixed chips, then Indie, then top genres by frequency', () => {
  const games = [
    ...Array.from({ length: 5 }, (_, i) => game({ appid: i, genres: ['Action', 'Indie'] })),
    ...Array.from({ length: 3 }, (_, i) => game({ appid: 10 + i, genres: ['RPG', 'Early Access', 'Free To Play'] })),
  ];
  expect(buildChips(games).map(filterKey)).toEqual(['all', 'sale', 'new', 'upcoming', 'popular', 'genre:Indie', 'genre:Action', 'genre:RPG']);
});
test('"new" means released: a stale "new" group with comingSoon does not count', () => {
  const released = game({ appid: 1, groups: ['new'] });
  const unreleased = game({ appid: 2, groups: ['new'], comingSoon: true });
  expect(isNewRelease(released)).toBe(true);
  expect(isNewRelease(unreleased)).toBe(false);
  expect(isNewRelease(game({ appid: 3, groups: ['sale'] }))).toBe(false);
  expect(matchesFilter(released, { kind: 'new' }, p)).toBe(true);
  expect(matchesFilter(unreleased, { kind: 'new' }, p)).toBe(false);
  expect(matchesFilter(unreleased, { kind: 'upcoming' }, p)).toBe(true);
});
test('popular filter matches the popular group and round-trips its key', () => {
  expect(matchesFilter(game({ groups: ['popular'] }), { kind: 'popular' }, p)).toBe(true);
  expect(matchesFilter(game({ groups: ['popular', 'sale'] }), { kind: 'popular' }, p)).toBe(true);
  expect(matchesFilter(game({ groups: ['new'] }), { kind: 'popular' }, p)).toBe(false);
  expect(filterKey({ kind: 'popular' })).toBe('popular');
  expect(parseFilterKey('popular')).toEqual({ kind: 'popular' });
  expect(buildCategories([]).map(filterKey)).toEqual(['sale', 'new', 'upcoming', 'popular']);
});

describe('hidden gems', () => {
  const gem = (over = {}) => game({ appid: 1, reviewCount: 1200, positive: 96, ...over });
  test('a gem is out, has between 50 and 2,000 reviews and at least 90 % positive', () => {
    expect(isGem(gem())).toBe(true);
    expect(isGem(gem({ reviewCount: 50, positive: 90 }))).toBe(true);
    expect(isGem(gem({ reviewCount: 2000 }))).toBe(true);
    expect(isGem(gem({ reviewCount: 49 }))).toBe(false);
    expect(isGem(gem({ reviewCount: 2001 }))).toBe(false);
    expect(isGem(gem({ positive: 89 }))).toBe(false);
    expect(isGem(gem({ positive: undefined }))).toBe(false);
    expect(isGem(gem({ comingSoon: true }))).toBe(false);
  });
  test('they are the first category, only when the catalog has some', () => {
    expect(buildCategories([gem()]).map(filterKey)).toEqual(['gems', 'sale', 'new', 'upcoming', 'popular']);
    expect(buildCategories([game()]).map(filterKey)).not.toContain('gems');
    expect(parseFilterKey('gems')).toEqual({ kind: 'gems' });
    expect(matchesFilter(gem(), { kind: 'gems' }, p)).toBe(true);
    expect(matchesFilter(game(), { kind: 'gems' }, p)).toBe(false);
  });
});
