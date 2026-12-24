import type { CatalogGame, RegionPrices } from '@shared/catalog';
import { FEED_CONFIG, type FeedConfig } from './config';
import { isOnSale } from './eligibility';

export type FeedFilter =
  | { kind: 'all' }
  | { kind: 'sale' }
  | { kind: 'new' }
  | { kind: 'upcoming' }
  | { kind: 'popular' }
  | { kind: 'gems' }
  | { kind: 'genre'; genre: string };

/** Recently released: in Steam's 'new' group and already out (the group can lag behind a stale comingSoon flag). */
export function isNewRelease(game: CatalogGame): boolean {
  return game.groups.includes('new') && !game.comingSoon;
}

/** Hidden gem: already out, very well reviewed and by few people. */
export function isGem(game: CatalogGame, cfg: FeedConfig = FEED_CONFIG): boolean {
  return !game.comingSoon && (game.positive ?? 0) >= cfg.gemMinPositive
    && game.reviewCount >= cfg.gemMinReviews && game.reviewCount <= cfg.gemMaxReviews;
}

const EXCLUDED_GENRES = new Set(['Early Access', 'Free To Play']);

export function matchesFilter(game: CatalogGame, filter: FeedFilter, prices: RegionPrices): boolean {
  switch (filter.kind) {
    case 'all': return true;
    case 'sale': return isOnSale(game, prices);
    case 'new': return isNewRelease(game);
    case 'upcoming': return game.comingSoon;
    case 'popular': return game.groups.includes('popular');
    case 'gems': return isGem(game);
    case 'genre': return game.genres.includes(filter.genre);
  }
}

export function filterKey(f: FeedFilter): string {
  return f.kind === 'genre' ? `genre:${f.genre}` : f.kind;
}

/** Inverse of filterKey for the filters a category screen can show; 'all' and unknown keys give null. */
export function parseFilterKey(key: string): FeedFilter | null {
  if (key === 'sale' || key === 'new' || key === 'upcoming' || key === 'popular' || key === 'gems') return { kind: key };
  if (key.startsWith('genre:') && key.length > 'genre:'.length) return { kind: 'genre', genre: key.slice('genre:'.length) };
  return null;
}

/** Search/category menu entries: the same list the chips used, without 'all'. */
export function buildCategories(games: CatalogGame[], maxGenres = 8): FeedFilter[] {
  return buildChips(games, maxGenres).filter((f) => f.kind !== 'all');
}

/** The genres of the menu, to choose the favourite ones. */
export function menuGenres(games: CatalogGame[]): string[] {
  return buildCategories(games).flatMap((f) => (f.kind === 'genre' ? [f.genre] : []));
}

export function buildChips(games: CatalogGame[], maxGenres = 8): FeedFilter[] {
  const counts = new Map<string, number>();
  for (const g of games) {
    for (const genre of g.genres) {
      if (EXCLUDED_GENRES.has(genre)) continue;
      counts.set(genre, (counts.get(genre) ?? 0) + 1);
    }
  }
  const ranked = [...counts.keys()]
    .filter((genre) => genre !== 'Indie')
    .sort((a, b) => (counts.get(b)! - counts.get(a)!) || a.localeCompare(b));
  const genres = (counts.has('Indie') ? ['Indie', ...ranked] : ranked).slice(0, maxGenres);
  return [
    { kind: 'all' },
    // A catalog saved before the review data existed has none to show.
    ...(games.some((g) => isGem(g)) ? [{ kind: 'gems' } as const] : []),
    { kind: 'sale' }, { kind: 'new' }, { kind: 'upcoming' }, { kind: 'popular' },
    ...genres.map((genre): FeedFilter => ({ kind: 'genre', genre })),
  ];
}
