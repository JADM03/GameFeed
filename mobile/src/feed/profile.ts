import type { CatalogGame } from '@shared/catalog';
import { FEED_CONFIG, type FeedConfig } from './config';

export interface Profile {
  version: 1;
  weights: Record<string, number>;
  signalCount: number;
  seen: number[];
  hidden: number[];
}

export type SignalKind = 'complete' | 'replay' | 'interest' | 'cart' | 'like' | 'filter' | 'skip' | 'save' | 'interested' | 'notInterested' | 'comment' | 'share';

export function emptyProfile(): Profile {
  return { version: 1, weights: {}, signalCount: 0, seen: [], hidden: [] };
}

export function applySignal(
  p: Profile,
  kind: SignalKind,
  genres: string[],
  cfg: FeedConfig = FEED_CONFIG,
): Profile {
  const weights = { ...p.weights };
  for (const g of genres) {
    const next = (weights[g] ?? 0) + cfg.deltas[kind];
    weights[g] = Math.min(cfg.weightMax, Math.max(cfg.weightMin, next));
  }
  return { ...p, weights, signalCount: p.signalCount + 1 };
}

export function markSeen(p: Profile, appid: number, cfg: FeedConfig = FEED_CONFIG): Profile {
  const seen = [...p.seen.filter((x) => x !== appid), appid];
  return { ...p, seen: seen.slice(-cfg.seenLimit) };
}

export function hide(p: Profile, appid: number, cfg: FeedConfig = FEED_CONFIG): Profile {
  const hidden = [...p.hidden.filter((x) => x !== appid), appid];
  return { ...p, hidden: hidden.slice(-cfg.hiddenLimit) };
}

export function scoreGame(p: Profile, game: CatalogGame): number {
  if (game.genres.length === 0) return 0;
  const sum = game.genres.reduce((acc, g) => acc + (p.weights[g] ?? 0), 0);
  return sum / game.genres.length;
}
