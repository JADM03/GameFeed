import type { CatalogGame, RegionPrices } from '@shared/catalog';
import { isEligible, type Platform } from './eligibility';

export interface SimilarOrigin { appid: number; tags: string[]; genres: string[] }

const MIN_TAGS = 3;

/** Tags in weight order; genres are appended only when there are too few tags. */
function effectiveTags(tags: readonly string[] | undefined, genres: readonly string[] | undefined): string[] {
  const base = (tags ?? []).map((t) => t.toLowerCase());
  if (base.length >= MIN_TAGS) return base;
  return [...new Set([...base, ...(genres ?? []).map((g) => g.toLowerCase())])];
}

// A game's effective tags never change, so each is worked out once however many times the list is rebuilt.
const ownTags = new WeakMap<CatalogGame, Set<string>>();
function tagSetOf(g: CatalogGame): Set<string> {
  let set = ownTags.get(g);
  if (!set) {
    set = new Set(effectiveTags(g.tags, g.genres));
    ownTags.set(g, set);
  }
  return set;
}

function shuffle<T>(items: T[], rng: () => number): T[] {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

export function similarGames(input: {
  origins: SimilarOrigin[]; games: CatalogGame[]; prices: RegionPrices; platform: Platform;
  hidden: readonly number[]; exclude: ReadonlySet<number>; rng: () => number;
}): CatalogGame[] {
  const { origins, games, prices, platform, hidden, exclude, rng } = input;
  const blocked = new Set<number>([...hidden, ...exclude, ...origins.map((o) => o.appid)]);
  // tag -> its total weight over every origin (the earlier an origin lists it, the more it counts)
  const weight = new Map<string, number>();
  for (const o of origins) {
    effectiveTags(o.tags, o.genres).forEach((t, i) => weight.set(t, (weight.get(t) ?? 0) + 1 / (1 + i)));
  }

  const buckets = new Map<number, CatalogGame[]>();
  for (const g of games) {
    if (blocked.has(g.appid) || !isEligible(g, prices, platform)) continue;
    let score = 0;
    for (const t of tagSetOf(g)) score += weight.get(t) ?? 0;
    if (score <= 0) continue;
    const key = Math.round(score * 10);
    const list = buckets.get(key);
    if (list) list.push(g); else buckets.set(key, [g]);
  }
  return [...buckets.keys()].sort((a, b) => b - a).flatMap((k) => shuffle(buckets.get(k)!, rng));
}
