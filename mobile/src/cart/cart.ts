import type { CatalogGame, PriceEntry, RegionPrices } from '@shared/catalog';
import { mergeLww } from '../sync/lww';

interface PriceAtAdd { final: number; currency: string; formatted: string }
export interface CartItem {
  appid: number; name: string; headerImage: string;
  addedAt: number; priceAtAdd: PriceAtAdd | null;
  carriedAt: number | null;
  updatedAt: number; deleted: boolean;
}
export type CartState = Record<string, CartItem>;
type CartAction =
  | { type: 'add'; game: CatalogGame; price: PriceEntry | undefined; currency: string; now: number }
  | { type: 'remove'; appid: number; now: number }
  | { type: 'markCarried'; appid: number; now: number }
  | { type: 'replace'; state: CartState };

export function cartReducer(s: CartState, a: CartAction): CartState {
  switch (a.type) {
    case 'add': {
      const key = String(a.game.appid);
      const existing = s[key];
      if (existing && !existing.deleted) return s;
      const priceAtAdd: PriceAtAdd | null = a.price && !a.game.isFree && !a.game.comingSoon
        ? { final: a.price.final, currency: a.currency, formatted: a.price.formatted }
        : null;
      return {
        ...s,
        [key]: {
          appid: a.game.appid, name: a.game.name, headerImage: a.game.headerImage,
          addedAt: a.now, priceAtAdd, carriedAt: null, updatedAt: a.now, deleted: false,
        },
      };
    }
    case 'remove': {
      const key = String(a.appid);
      const existing = s[key];
      if (!existing || existing.deleted) return s;
      return { ...s, [key]: { ...existing, deleted: true, updatedAt: a.now } };
    }
    case 'markCarried': {
      const key = String(a.appid);
      const existing = s[key];
      if (!existing || existing.deleted) return s;
      return { ...s, [key]: { ...existing, carriedAt: a.now, updatedAt: a.now } };
    }
    case 'replace':
      return a.state;
  }
}

export function visibleItems(s: CartState): CartItem[] {
  return Object.values(s).filter((i) => !i.deleted).sort((a, b) => b.addedAt - a.addedAt);
}

export function cartCount(s: CartState): number {
  return visibleItems(s).length;
}

interface CartTotal { amount: number; currency: string; counted: number; excluded: number }

export function estimateTotal(items: CartItem[], prices: RegionPrices): CartTotal {
  let amount = 0;
  let counted = 0;
  for (const i of items) {
    const p = prices.prices[String(i.appid)];
    if (p) { amount += p.final; counted += 1; }
  }
  return { amount, currency: prices.currency, counted, excluded: items.length - counted };
}

export function sameItem(a: CartItem, b: CartItem): boolean {
  const pa = a.priceAtAdd;
  const pb = b.priceAtAdd;
  const samePrice = pa === pb || (!!pa && !!pb && pa.final === pb.final && pa.currency === pb.currency && pa.formatted === pb.formatted);
  return samePrice && a.appid === b.appid && a.name === b.name && a.headerImage === b.headerImage &&
    a.addedAt === b.addedAt && a.carriedAt === b.carriedAt && a.updatedAt === b.updatedAt && a.deleted === b.deleted;
}

export function sameCart(a: CartState, b: CartState): boolean {
  const ka = Object.keys(a);
  if (ka.length !== Object.keys(b).length) return false;
  return ka.every((k) => b[k] !== undefined && sameItem(a[k], b[k]));
}

/** Last-write-wins per game (see mergeLww). */
export function mergeCarts(local: CartState, remote: CartState): { merged: CartState; toPush: CartItem[] } {
  return mergeLww(local, remote, sameItem);
}
