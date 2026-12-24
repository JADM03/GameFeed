import type { CatalogGame, RegionPrices } from '@shared/catalog';
import { FEED_CONFIG, type FeedConfig } from './config';
import { isEligible, isOnSale, type Platform } from './eligibility';
import { isGem, isNewRelease, matchesFilter, type FeedFilter } from './filters';
import { scoreGame, type Profile } from './profile';

export interface BatchInput {
  games: CatalogGame[]; prices: RegionPrices; profile: Profile; filter: FeedFilter; platform: Platform;
  shown: number[];          // appids already shown this session, in order
  rng: () => number;        // Math.random in production; seeded in tests
  cfg?: FeedConfig;
}

interface Layers { fresh: CatalogGame[]; seen: CatalogGame[]; shown: CatalogGame[] }

/** Fresh (neither seen nor shown), seen but not shown (oldest first), shown (oldest first). */
function splitLayers(candidates: CatalogGame[], seen: number[], shown: number[]): Layers {
  const byId = new Map(candidates.map((g) => [g.appid, g]));
  const shownSet = new Set(shown);
  const seenSet = new Set(seen);
  const pick = (ids: number[]) => [...new Set(ids)].flatMap((id) => (byId.has(id) ? [byId.get(id)!] : []));
  return {
    fresh: candidates.filter((g) => !shownSet.has(g.appid) && !seenSet.has(g.appid)),
    seen: pick(seen.filter((id) => !shownSet.has(id))),
    shown: pick(shown),
  };
}

/** All fresh games if they cover `need`; otherwise topped up to `need` from older layers, oldest first. */
function topUp(l: Layers, need: number): CatalogGame[] {
  if (l.fresh.length >= need) return l.fresh;
  return [...l.fresh, ...l.seen, ...l.shown].slice(0, Math.max(0, need));
}

/** Splits `total` by `shares` with the largest remainder method. */
function allocate(total: number, shares: number[]): number[] {
  const exact = shares.map((s) => total * s);
  const counts = exact.map(Math.floor);
  let left = total - counts.reduce((a, b) => a + b, 0);
  const order = exact.map((_, i) => i).sort((a, b) => (exact[b] - counts[b]) - (exact[a] - counts[a]));
  for (const i of order) {
    if (left <= 0) break;
    counts[i] += 1;
    left -= 1;
  }
  return counts;
}

function shuffle<T>(items: T[], rng: () => number): T[] {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

/** Places `specials` evenly spread among `main`. */
function interleave<T>(main: T[], specials: T[]): T[] {
  if (main.length === 0) return specials;
  const total = main.length + specials.length;
  const slots = new Set(specials.map((_, i) => Math.floor(((i + 1) * total) / (specials.length + 1))));
  const out: T[] = [];
  let m = 0;
  let s = 0;
  for (let pos = 0; pos < total; pos++) out.push(slots.has(pos) ? specials[s++] : main[m++]);
  return out;
}

const isPopularOnly = (g: CatalogGame) => g.groups.length > 0 && g.groups.every((x) => x === 'popular');

/**
 * For you: games whose only group is 'popular' may fill at most `popularShare` of a batch, so the
 * pool keeps just that many (unseen ones first). If the other games cannot fill a batch, the
 * popular ones needed to complete it stay, so the feed never runs short.
 */
function capPopularOnly(candidates: CatalogGame[], shown: number[], seen: number[], cfg: FeedConfig, rng: () => number): CatalogGame[] {
  const popular = candidates.filter(isPopularOnly);
  const rest = candidates.filter((g) => !isPopularOnly(g));
  const limit = Math.max(Math.round(cfg.batchSize * cfg.popularShare), cfg.batchSize - rest.length);
  if (popular.length <= limit) return candidates;
  const old = new Set([...shown, ...seen]);
  const ordered = shuffle(popular, rng);
  const kept = [...ordered.filter((g) => !old.has(g.appid)), ...ordered.filter((g) => old.has(g.appid))].slice(0, limit);
  const keptIds = new Set(kept.map((g) => g.appid));
  return candidates.filter((g) => !isPopularOnly(g) || keptIds.has(g.appid));
}

/** Small, capped nudge from a game's public like count; never enough to outweigh a strong taste. */
export function likeBoost(likes: number, cfg: FeedConfig = FEED_CONFIG): number {
  return Math.min(cfg.likeBoostMax, cfg.likeBoostScale * Math.log10(1 + Math.max(0, likes)));
}

/** For you score: taste plus the like nudge. */
export function forYouScore(profile: Profile, game: CatalogGame, cfg: FeedConfig = FEED_CONFIG): number {
  return scoreGame(profile, game) + likeBoost(game.likes, cfg);
}

/** The gems a For you batch reserves a place for: never shown nor seen, the closest to the user's taste first. */
function pickGems(eligible: CatalogGame[], profile: Profile, shown: number[], cfg: FeedConfig, rng: () => number): CatalogGame[] {
  const old = new Set([...shown, ...profile.seen]);
  return shuffle(eligible.filter((g) => isGem(g, cfg) && !old.has(g.appid)), rng)
    .map((g) => ({ g, score: forYouScore(profile, g, cfg) }))
    .sort((a, b) => b.score - a.score)
    .slice(0, Math.round(cfg.batchSize * cfg.gemShare))
    .map((x) => x.g);
}

export function buildBatch(input: BatchInput): CatalogGame[] {
  const { games, prices, profile, filter, platform, shown, rng } = input;
  const cfg = input.cfg ?? FEED_CONFIG;
  const n = cfg.batchSize;

  const hidden = new Set(profile.hidden);
  const eligible = games.filter((g) => !hidden.has(g.appid) && isEligible(g, prices, platform) && matchesFilter(g, filter, prices));
  // The gems are set apart first: most are only in the 'popular' group, whose cap would leave them out.
  const gems = filter.kind === 'all' ? pickGems(eligible, profile, shown, cfg, rng) : [];
  const gemIds = new Set(gems.map((g) => g.appid));
  const others = eligible.filter((g) => !gemIds.has(g.appid));
  const candidates = filter.kind === 'all' ? capPopularOnly(others, shown, profile.seen, cfg, rng) : others;
  if (candidates.length === 0) return gems;
  const target = Math.min(n - gems.length, candidates.length);

  const unreviewedSlots = Math.round(n * cfg.unreviewedShare);
  const exploreSlots = Math.round(n * cfg.exploreShare) - unreviewedSlots;
  const mainSlots = n - gems.length - unreviewedSlots - exploreSlots;

  const taken = new Set<number>();
  const untaken = (from: CatalogGame[]) => from.filter((g) => !taken.has(g.appid));
  const keep = (picked: CatalogGame[]) => { picked.forEach((g) => taken.add(g.appid)); return picked; };
  const take = (from: CatalogGame[], count: number) => keep(shuffle(untaken(from), rng).slice(0, Math.max(0, count)));
  const takeInOrder = (from: CatalogGame[], count: number) => keep(untaken(from).slice(0, Math.max(0, count)));

  // Unreviewed games get their quota (fresh first, then oldest seen) and, when released, the
  // 'new' share after the ok ones; beyond that they are a last resort, so recycled ok games are
  // preferred over flooding the feed with unreviewed ones.
  const okLayers = splitLayers(candidates.filter((g) => g.quality === 'ok'), profile.seen, shown);
  const unLayers = splitLayers(candidates.filter((g) => g.quality === 'new-unreviewed'), profile.seen, shown);
  const quotaPool = [...shuffle(unLayers.fresh, rng), ...unLayers.seen];
  const quota = Math.min(unreviewedSlots, quotaPool.length);
  const ok = topUp(okLayers, target - quota);
  const lastResort = [...shuffle(unLayers.fresh, rng), ...unLayers.seen, ...unLayers.shown];
  // The quota is reserved first so the 'new' pools below can never eat into it.
  const unreviewedPicks = takeInOrder(quotaPool, quota);
  // Most recent releases have no reviews yet, so released unreviewed games may also fill the
  // 'new' share (cold mix and exploration), always after the ok ones.
  const unreviewedNew = quotaPool.filter(isNewRelease);
  let main: CatalogGame[];
  let explore: CatalogGame[] = [];

  if (profile.signalCount < cfg.coldStartSignals) {
    const [nNew, nSale, nUpcoming] = allocate(mainSlots + exploreSlots, [cfg.mix.new, cfg.mix.sale, cfg.mix.upcoming]);
    main = [
      ...takeInOrder([...shuffle(ok.filter(isNewRelease), rng), ...unreviewedNew], nNew),
      ...take(ok.filter((g) => isOnSale(g, prices)), nSale),
      ...take(ok.filter((g) => g.comingSoon), nUpcoming),
    ];
    main.push(...take(ok, mainSlots + exploreSlots - main.length));
  } else {
    const scored = shuffle(ok, rng).map((g) => ({ g, score: forYouScore(profile, g, cfg), taste: scoreGame(profile, g) }));
    const top = [...scored].sort((a, b) => b.score - a.score).slice(0, cfg.exploitTopK).map((x) => x.g);
    main = take(top, mainSlots);
    main.push(...take(ok, mainSlots - main.length));
    const cold = scored.filter((x) => x.taste <= 0).map((x) => x.g);
    const coldUnreviewedNew = unreviewedNew.filter((g) => scoreGame(profile, g) <= 0);
    explore = takeInOrder([...shuffle(cold.filter(isNewRelease), rng), ...coldUnreviewedNew], exploreSlots);
    explore.push(...take(cold, exploreSlots - explore.length));
    explore.push(...take(ok, exploreSlots - explore.length));
  }

  unreviewedPicks.push(...take(ok, unreviewedSlots - unreviewedPicks.length));
  const special = [...explore, ...unreviewedPicks];

  // Whatever is still short (small pools) is topped up with any ok game left, then unreviewed.
  main.push(...take(ok, target - main.length - special.length));
  main.push(...takeInOrder(lastResort, target - main.length - special.length));

  const batch = interleave(shuffle(main, rng), shuffle([...special, ...gems], rng));
  const last = shown[shown.length - 1];
  if (batch.length > 1 && batch[0].appid === last) [batch[0], batch[1]] = [batch[1], batch[0]];
  return batch;
}
