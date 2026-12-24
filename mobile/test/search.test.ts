import { buildCategories, filterKey, parseFilterKey, type FeedFilter } from '../src/feed/filters';
import { normalize, search } from '../src/feed/search';
import { game, prices } from './helpers';

const label = (f: FeedFilter) => (f.kind === 'genre' ? f.genre : { all: 'For you', sale: 'Ofertas', new: 'Nuevos', upcoming: 'Próximamente', popular: 'Populares', gems: 'Joyas ocultas' }[f.kind]);
const free = (appid: number, name: string, extra: object = {}) => game({ appid, name, isFree: true, ...extra });

function run(q: string, games = [free(1, 'Alpha')], extra: Partial<Parameters<typeof search>[1]> = {}) {
  const categories = buildCategories([game({ genres: ['Acción', 'RPG'] })]);
  return search(q, { games, prices: prices({}), platform: 'native', categories, label, ...extra });
}

test('empty or blank query returns all categories and no games', () => {
  const r = run('   ');
  expect(r.games).toEqual([]);
  expect(r.categories.map(filterKey)).toEqual(['sale', 'new', 'upcoming', 'popular', 'genre:Acción', 'genre:RPG']);
  expect(run('').categories).toHaveLength(6);
});

test('matches without accents or case: "ACCIÓN" and "accion" find the Acción label and the same games', () => {
  const games = [free(1, 'Acción total'), free(2, 'Other')];
  const a = run('ACCIÓN', games);
  const b = run('accion', games);
  expect(a.categories.map(filterKey)).toEqual(['genre:Acción']);
  expect(b).toEqual(a);
  expect(a.games.map((g) => g.appid)).toEqual([1]);
  expect(normalize('  ÁrBol ')).toBe('arbol');
});

test('categories come first; games starting with the query come before the rest, then alphabetical; at most 30', () => {
  const games = [free(1, 'Zed Star'), free(2, 'Star Zed'), free(3, 'Alpha Star'), free(4, 'Star Alpha')];
  expect(run('star', games).games.map((g) => g.name)).toEqual(['Star Alpha', 'Star Zed', 'Alpha Star', 'Zed Star']);
  const many = Array.from({ length: 40 }, (_, i) => free(i + 1, `Game ${String(i).padStart(2, '0')}`));
  expect(run('game', many).games).toHaveLength(30);
  expect(run('game', many, { limit: 5 }).games).toHaveLength(5);
  expect(run('rpg').categories.map(filterKey)).toEqual(['genre:RPG']);
});

test('only games eligible for the region and platform are returned; it searches every eligible game, whatever a profile hides', () => {
  const games = [
    game({ appid: 1, name: 'Paid listed' }),
    game({ appid: 2, name: 'Paid unlisted' }),
    free(3, 'Free no source', { trailer: { hls: null, mp4: null, thumbnail: 't' } }),
    free(4, 'Free ok'),
  ];
  const p = prices({ 1: { initial: 100, final: 100, discountPercent: 0, formatted: '1' } });
  const r = search('', { games, prices: p, platform: 'native', categories: [], label });
  expect(r.games).toEqual([]);
  const found = search('paid', { games, prices: p, platform: 'native', categories: [], label });
  expect(found.games.map((g) => g.appid)).toEqual([1]);
  expect(search('free', { games, prices: p, platform: 'native', categories: [], label }).games.map((g) => g.appid)).toEqual([4]);
});

test('parseFilterKey inverts filterKey for every kind; unknown keys give null', () => {
  const all: FeedFilter[] = [{ kind: 'sale' }, { kind: 'new' }, { kind: 'upcoming' }, { kind: 'popular' }, { kind: 'genre', genre: 'Action' }, { kind: 'genre', genre: 'A:b' }];
  for (const f of all) expect(parseFilterKey(filterKey(f))).toEqual(f);
  expect(parseFilterKey('all')).toBeNull();
  expect(parseFilterKey('nope')).toBeNull();
  expect(parseFilterKey('genre:')).toBeNull();
  expect(parseFilterKey('')).toBeNull();
});

test('buildCategories is buildChips without "all"', () => {
  expect(buildCategories([game({ genres: ['RPG'] })]).map(filterKey)).toEqual(['sale', 'new', 'upcoming', 'popular', 'genre:RPG']);
});
