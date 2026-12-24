import type { CatalogGame, Trailer } from './catalog.js';

export interface SteamAppData {
  type: string;
  name: string;
  steam_appid: number;
  is_free: boolean;
  header_image: string;
  genres?: { description: string }[];
  categories?: { description: string }[];
  release_date: { coming_soon: boolean; date: string };
  recommendations?: { total: number };
  content_descriptors?: { ids: number[] | null };
  required_age?: number | string;
  movies?: {
    highlight?: boolean;
    thumbnail: string;
    mp4?: Record<string, string>;
    hls_h264?: string;
  }[];
  short_description?: string;
  screenshots?: { path_thumbnail: string; path_full: string }[];
  developers?: string[];
  publishers?: string[];
  price_overview?: {
    currency: string;
    initial: number;
    final: number;
    discount_percent: number;
    final_formatted: string;
  };
}

export const ADULT_DESCRIPTOR_IDS = [3, 4] as const;

export type LiveGame = Omit<CatalogGame, 'groups' | 'quality' | 'trailer' | 'likes' | 'comments'> & { trailer: Trailer | null };

export function isAdult(data: SteamAppData, adultIds: readonly number[]): boolean {
  const ids = data.content_descriptors?.ids ?? [];
  return ids.some((id) => adultIds.includes(id));
}

/** Community tags that give an adult game away, as names (the catalog) or as Steam's ids (the live lookups). */
export interface AdultTags<T> { hentai: T; explicit: readonly T[] }
export const ADULT_TAG_NAMES: AdultTags<string> = { hentai: 'Hentai', explicit: ['Sexual Content', 'Nudity'] };
export const ADULT_TAG_IDS: AdultTags<number> = { hentai: 9130, explicit: [12095, 6650] };

/**
 * Some erotic games do not carry Steam's adult warnings, but their tags tell. Players vote the tags, sometimes as a joke
 * (cozy games end up with «Hentai» in the last place), so it only counts among the eight most voted, or anywhere when
 * the game has both «Sexual Content» and «Nudity» and one of them is among the three most voted.
 * `tags` goes from most to least voted.
 */
export function hasAdultTags<T>(tags: readonly T[], names: AdultTags<T>): boolean {
  const at = tags.indexOf(names.hentai);
  if (at === -1) return false;
  return at < 8 || (names.explicit.every((t) => tags.includes(t)) && tags.slice(0, 3).some((t) => names.explicit.includes(t)));
}

const MONTHS: Record<string, number> = {
  jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6,
  jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12,
};

export function parseSteamDate(raw: string): string | null {
  const text = raw.trim();
  // Plain indexing: array destructuring would need a Babel runtime helper, which
  // is not resolvable from this directory under Jest.
  let day: string, mon: string, year: string;
  let m = /^(\d{1,2})\s+([A-Za-z]{3,9}),?\s+(\d{4})$/.exec(text);
  if (m) {
    day = m[1]!; mon = m[2]!; year = m[3]!;
  } else {
    m = /^([A-Za-z]{3,9})\s+(\d{1,2}),?\s+(\d{4})$/.exec(text);
    if (!m) return null;
    mon = m[1]!; day = m[2]!; year = m[3]!;
  }
  const month = MONTHS[mon.slice(0, 3).toLowerCase()];
  if (!month) return null;
  const d = Number(day);
  const y = Number(year);
  const daysInMonth = new Date(Date.UTC(y, month, 0)).getUTCDate();
  if (d < 1 || d > daysInMonth) return null;
  const pad = (n: number, w: number) => String(n).padStart(w, '0');
  return `${pad(y, 4)}-${pad(month, 2)}-${pad(d, 2)}`;
}

function pickTrailer(movies: SteamAppData['movies']): Trailer | null {
  if (!movies || movies.length === 0) return null;
  const movie = movies.find((mv) => mv.highlight === true) ?? movies[0]!;
  const mp4 = movie.mp4?.max ?? movie.mp4?.['480'];
  const hls = movie.hls_h264;
  if (!mp4 && !hls) return null;
  const trailer: Trailer = { thumbnail: movie.thumbnail };
  if (mp4) trailer.mp4 = mp4;
  if (hls) trailer.hls = hls;
  return trailer;
}

export function normalizeSteamApp(data: SteamAppData): LiveGame | null {
  if (data.type !== 'game') return null;
  return {
    appid: data.steam_appid,
    name: data.name,
    headerImage: data.header_image,
    genres: (data.genres ?? []).map((x) => x.description),
    categories: (data.categories ?? []).map((x) => x.description),
    tags: [],
    releaseDate: parseSteamDate(data.release_date.date),
    releaseDateRaw: data.release_date.date,
    comingSoon: data.release_date.coming_soon,
    reviewCount: data.recommendations?.total ?? 0,
    isFree: data.is_free,
    trailer: pickTrailer(data.movies),
  };
}

/** What IStoreBrowseService/GetItems says about a game besides its tags. */
export interface ItemExtras {
  reviews?: { summary_filtered?: { review_count?: number; percent_positive?: number } };
  platforms?: { steam_deck_compat_category?: number };
}
/** The part of GetItems' data_request that asks for ItemExtras. */
export const ITEM_EXTRAS_REQUEST = { include_reviews: true, include_platforms: true } as const;
export interface ItemReviews { count: number; positive: number }
export type DeckRating = NonNullable<CatalogGame['deck']>;

/** null when Steam gives no usable reviews. */
export function itemReviews(item: ItemExtras): ItemReviews | null {
  const s = item.reviews?.summary_filtered;
  if (typeof s?.review_count !== 'number' || typeof s.percent_positive !== 'number' || s.review_count <= 0) return null;
  return { count: s.review_count, positive: s.percent_positive };
}

export function itemDeck(item: ItemExtras): DeckRating | undefined {
  const c = item.platforms?.steam_deck_compat_category;
  return c === 1 || c === 2 || c === 3 ? c : undefined;
}

/**
 * The game fields those extras fill. Steam leaves the review count out of the details of many games, so this one
 * replaces it when there is one.
 */
export function extrasOf(reviews: ItemReviews | null | undefined, deck: DeckRating | undefined): Pick<Partial<CatalogGame>, 'reviewCount' | 'positive' | 'deck'> {
  return {
    ...(reviews ? { reviewCount: reviews.count, positive: reviews.positive } : {}),
    ...(deck !== undefined ? { deck } : {}),
  };
}
