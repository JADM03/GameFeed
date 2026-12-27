import type { PriceEntry } from '../../shared/catalog.js';

interface PriceHistoryEntry {
  lastFinal: number;
  lowestFinal: number;
  lowestAt: string;
  updatedAt: string;
}

export type PriceHistory = Record<string, PriceHistoryEntry>;

export function mergeHistory(
  prev: PriceHistory,
  prices: Record<string, PriceEntry>,
  nowIso: string,
): PriceHistory {
  const next: PriceHistory = { ...prev };
  for (const [appid, price] of Object.entries(prices)) {
    const before = prev[appid];
    if (!before) {
      next[appid] = { lastFinal: price.final, lowestFinal: price.final, lowestAt: nowIso, updatedAt: nowIso };
      continue;
    }
    const lowered = price.final < before.lowestFinal;
    next[appid] = {
      lastFinal: price.final,
      lowestFinal: lowered ? price.final : before.lowestFinal,
      lowestAt: lowered ? nowIso : before.lowestAt,
      updatedAt: nowIso,
    };
  }
  return next;
}
