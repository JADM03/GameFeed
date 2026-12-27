import type { CatalogGame, RegionPrices } from '@shared/catalog';
import { isEligible, type Platform } from './eligibility';
import { scoreGame, type Profile } from './profile';

function shuffle<T>(items: T[], rng: () => number): T[] {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

interface DiscoverBatchInput {
  games: CatalogGame[]; prices: RegionPrices; platform: Platform; profile: Profile;
  shown: number[]; rng: () => number; size: number;
}

/** Up to `size` games not in `shown`: eligible, not hidden, score <= 0; unseen before seen, then by |score| ascending, ties shuffled. */
export function buildDiscoverBatch({ games, prices, platform, profile, shown, rng, size }: DiscoverBatchInput): CatalogGame[] {
  const seen = new Set(profile.seen);
  const hidden = new Set(profile.hidden);
  const skip = new Set(shown);
  const unseen = new Map<number, CatalogGame[]>();
  const seenGroups = new Map<number, CatalogGame[]>();
  for (const g of games) {
    if (skip.has(g.appid) || hidden.has(g.appid) || !isEligible(g, prices, platform)) continue;
    const score = scoreGame(profile, g);
    if (score > 0) continue;
    const groups = seen.has(g.appid) ? seenGroups : unseen;
    const key = Math.abs(score);
    const group = groups.get(key);
    if (group) group.push(g);
    else groups.set(key, [g]);
  }
  const order = (groups: Map<number, CatalogGame[]>) =>
    [...groups.keys()].sort((a, b) => a - b).flatMap((k) => shuffle(groups.get(k)!, rng));
  return [...order(unseen), ...order(seenGroups)].slice(0, size);
}
