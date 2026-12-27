export type GameGroup = 'new' | 'sale' | 'upcoming' | 'popular';
export type Quality = 'ok' | 'new-unreviewed';
export interface Trailer { hls?: string; mp4?: string; thumbnail: string }
export interface CatalogGame {
  appid: number; name: string; headerImage: string;
  genres: string[]; categories: string[];
  tags: string[];               // English community tags, max 20, by weight; [] when unknown
  releaseDate: string | null;   // ISO yyyy-mm-dd; null when unknown
  releaseDateRaw: string;
  // Upcoming games normally have no price entry: a missing price for a comingSoon
  // game means "not purchasable yet", not "not sold in this region".
  comingSoon: boolean;
  reviewCount: number; isFree: boolean;
  /** Share of positive reviews (0-100); absent when Steam gives none. */
  positive?: number;
  /** Steam Deck: 1 unsupported, 2 playable, 3 verified; absent when Steam has not rated the game. */
  deck?: 1 | 2 | 3;
  likes: number;                // trailer likes from Firestore likeCounts; 0 when unknown
  comments: number;             // comment count from Firestore commentCounts; 0 when unknown
  groups: GameGroup[]; quality: Quality; trailer: Trailer;
  /** App only, never published: a game read live from the store that is not in the catalog (its `likes` means nothing). */
  offCatalog?: true;
}
export interface Catalog {
  version: 1;
  generatedAt: string;
  /** When the like counts were read (ISO); absent when the run read none. Likes made before it are counted in `likes`. */
  likesAt?: string;
  games: CatalogGame[];
}
export interface PriceEntry { initial: number; final: number; discountPercent: number; formatted: string; saleEndsAt?: string }
// See CatalogGame.comingSoon: absent prices for upcoming games mean "not purchasable yet".
export interface RegionPrices { version: 1; region: string; currency: string; generatedAt: string; prices: Record<string, PriceEntry> }

/** public/version.json: the generatedAt of each published file, so the app downloads only what changed. */
export interface CatalogVersion { version: 1; catalog: string; prices: Record<string, string> }
