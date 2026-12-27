import type { CatalogGame, RegionPrices } from '@shared/catalog';
import { isEligible, type Platform } from './eligibility';
import type { FeedFilter } from './filters';

/** Lowercase, accents removed, surrounding spaces trimmed. */
export function normalize(s: string): string {
  return s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().trim();
}

interface SearchResult { categories: FeedFilter[]; games: CatalogGame[] }

interface SearchInput {
  games: CatalogGame[];
  prices: RegionPrices;
  platform: Platform;
  categories: FeedFilter[];
  label(f: FeedFilter): string;
  limit?: number;
}

/** Local search over the downloaded catalog. A blank query lists every category and no games. */
export function search(q: string, { games, prices, platform, categories, label, limit = 30 }: SearchInput): SearchResult {
  const needle = normalize(q);
  if (needle === '') return { categories, games: [] };
  const matched = games
    .filter((g) => isEligible(g, prices, platform))
    .map((g) => ({ game: g, name: normalize(g.name) }))
    .filter((e) => e.name.includes(needle))
    .sort((a, b) => {
      const sa = a.name.startsWith(needle) ? 0 : 1;
      const sb = b.name.startsWith(needle) ? 0 : 1;
      return sa - sb || a.name.localeCompare(b.name);
    });
  return {
    categories: categories.filter((f) => normalize(label(f)).includes(needle)),
    games: matched.slice(0, limit).map((e) => e.game),
  };
}
