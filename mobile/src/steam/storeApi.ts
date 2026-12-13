import { formatMoney } from '../format';
import type { PriceEntry } from '@shared/catalog';
import type { RegionCode } from '@shared/regions';
import { ADULT_DESCRIPTOR_IDS, isAdult, normalizeSteamApp } from '@shared/steam';
import type { LiveGame, SteamAppData } from '@shared/steam';

export interface StoreHit { appid: number; name: string; image: string; price: PriceEntry | null; currency: string | null; tags: string[] }
export type StoreLang = 'english' | 'spanish';
export interface StoreOpts { fetchFn?: typeof fetch; signal?: AbortSignal }
export interface LiveResult { game: LiveGame & { tags: string[] }; price: PriceEntry | null; currency: string | null }

/** Each store request is aborted after this long. */
export const STORE_TIMEOUT_MS = 8_000;
const MAX_TAGS = 20;

class RequestFailed extends Error {}

async function getJson<T>(url: string, opts: StoreOpts | undefined): Promise<T> {
  const fetchFn = opts?.fetchFn ?? fetch;
  const ctrl = new AbortController();
  const outer = opts?.signal;
  const onOuterAbort = () => ctrl.abort();
  if (outer) {
    if (outer.aborted) ctrl.abort();
    else outer.addEventListener('abort', onOuterAbort);
  }
  const timer = setTimeout(() => ctrl.abort(), STORE_TIMEOUT_MS);
  try {
    const response = await fetchFn(url, { signal: ctrl.signal });
    if (!response.ok) throw new RequestFailed(`HTTP ${response.status}`);
    return (await response.json()) as T;
  } finally {
    clearTimeout(timer);
    outer?.removeEventListener('abort', onOuterAbort);
  }
}

interface ItemInfo { tagids: number[]; descriptors: number[]; isGame: boolean }
interface GetItemsResponse {
  response?: {
    store_items?: {
      appid?: number;
      type?: number | string;
      tagids?: number[];
      tags?: { tagid?: number; weight?: number }[];
      content_descriptorids?: number[];
    }[];
  };
}

function getItemsUrl(appids: number[], lang: StoreLang, region: RegionCode): string {
  const input = {
    ids: appids.map((appid) => ({ appid })),
    context: { language: lang, country_code: region.toUpperCase() },
    data_request: { include_tag_count: MAX_TAGS },
  };
  return `https://api.steampowered.com/IStoreBrowseService/GetItems/v1/?input_json=${encodeURIComponent(JSON.stringify(input))}`;
}

function orderedTagIds(item: NonNullable<NonNullable<GetItemsResponse['response']>['store_items']>[number]): number[] {
  const weighted = (item.tags ?? []).filter((t) => typeof t?.tagid === 'number');
  if (weighted.length > 0) {
    return [...weighted].sort((a, b) => (b.weight ?? 0) - (a.weight ?? 0)).map((t) => t.tagid as number);
  }
  return Array.isArray(item.tagids) ? item.tagids.filter((n) => typeof n === 'number') : [];
}

/** appid -> tag ids and descriptors for the items GetItems confirmed; null when the call fails. */
async function getItems(
  appids: number[], region: RegionCode, lang: StoreLang, opts?: StoreOpts,
): Promise<Map<number, ItemInfo> | null> {
  try {
    const body = await getJson<GetItemsResponse>(getItemsUrl(appids, lang, region), opts);
    const out = new Map<number, ItemInfo>();
    for (const item of body?.response?.store_items ?? []) {
      if (typeof item?.appid !== 'number') continue;
      // neither field present: Steam gave no tag data, so the item stays unconfirmed
      if (item.tags === undefined && item.tagids === undefined) continue;
      out.set(item.appid, {
        tagids: orderedTagIds(item).slice(0, MAX_TAGS),
        descriptors: Array.isArray(item.content_descriptorids) ? item.content_descriptorids : [],
        // GetItems store_items carry a numeric `type` (0 = game); the shape is unverified live, so
        // an absent type counts as a game and the appdetails check stays the authority elsewhere
        isGame: item.type === undefined || item.type === 0 || item.type === 'game',
      });
    }
    return out;
  } catch {
    return null;
  }
}

const tagNameMemo = new Map<StoreLang, Promise<Map<number, string>>>();
const liveMemo = new Map<string, Promise<LiveResult | null>>();

/** Forgets every memoized tag list and live game (tests, or after a language change). */
export function clearStoreMemo(): void {
  tagNameMemo.clear();
  liveMemo.clear();
}

function loadTagNames(lang: StoreLang, opts?: StoreOpts): Promise<Map<number, string>> {
  let p = tagNameMemo.get(lang);
  if (!p) {
    // UNVERIFIED live: this public endpoint must be checked on a device. If it fails or is empty
    // the hits are still returned, with no tags.
    p = getJson<{ tagid?: number; name?: string }[]>(`https://store.steampowered.com/tagdata/populartags/${lang}`, opts)
      .then((list) => {
        const names = new Map<number, string>();
        for (const t of Array.isArray(list) ? list : []) {
          if (typeof t?.tagid === 'number' && typeof t.name === 'string' && t.name) names.set(t.tagid, t.name);
        }
        return names;
      });
    tagNameMemo.set(lang, p);
    // do not keep a failure: the next call tries again
    p.catch(() => { if (tagNameMemo.get(lang) === p) tagNameMemo.delete(lang); });
  }
  return p;
}

async function tagNamesFor(
  infos: Iterable<ItemInfo>, lang: StoreLang, opts?: StoreOpts,
): Promise<Map<number, string> | null> {
  let any = false;
  for (const i of infos) if (i.tagids.length > 0) { any = true; break; }
  if (!any) return new Map();
  try { return await loadTagNames(lang, opts); } catch { return null; }
}

const namesOf = (info: ItemInfo, names: Map<number, string>): string[] =>
  info.tagids.map((id) => names.get(id)).filter((n): n is string => !!n).slice(0, MAX_TAGS);

const isAdultId = (ids: number[]): boolean => ids.some((id) => (ADULT_DESCRIPTOR_IDS as readonly number[]).includes(id));

function safeMoney(cents: number, currency: string): string {
  try { return formatMoney(cents, currency); } catch { return `${currency} ${(cents / 100).toFixed(2)}`; }
}

function priceFromOverview(p: SteamAppData['price_overview']): PriceEntry | null {
  if (!p) return null;
  return {
    initial: p.initial, final: p.final, discountPercent: p.discount_percent,
    formatted: safeMoney(p.final, p.currency),
  };
}

interface SearchItem {
  type?: string; id?: number; name?: string; tiny_image?: string;
  price?: { currency?: string; initial?: number; final?: number };
}

function priceFromSearch(p: SearchItem['price']): PriceEntry | null {
  if (!p || typeof p.final !== 'number' || typeof p.currency !== 'string') return null;
  const initial = typeof p.initial === 'number' ? p.initial : p.final;
  return {
    initial,
    final: p.final,
    discountPercent: initial > p.final ? Math.round((1 - p.final / initial) * 100) : 0,
    formatted: safeMoney(p.final, p.currency),
  };
}

async function loadLive(
  appid: number, region: RegionCode, lang: StoreLang, opts: StoreOpts | undefined, skipItems: boolean,
): Promise<LiveResult | null> {
  try {
    const url = `https://store.steampowered.com/api/appdetails?appids=${appid}&cc=${region.toUpperCase()}&l=${lang}`;
    const body = await getJson<Record<string, { success?: boolean; data?: SteamAppData } | undefined>>(url, opts);
    const entry = body?.[String(appid)];
    if (!entry?.success || !entry.data) return null;
    const data = entry.data;
    if (isAdult(data, ADULT_DESCRIPTOR_IDS)) return null;
    const game = normalizeSteamApp(data);
    if (!game) return null;
    let tags = game.genres.slice(0, MAX_TAGS);
    const items = skipItems ? null : await getItems([appid], region, lang, opts);
    const info = items?.get(appid);
    if (info) {
      if (isAdultId(info.descriptors)) return null;
      const names = await tagNamesFor([info], lang, opts);
      const named = names ? namesOf(info, names) : [];
      if (named.length > 0) tags = named;
    }
    return { game: { ...game, tags }, price: priceFromOverview(data.price_overview), currency: data.price_overview?.currency ?? null };
  } catch {
    return null;
  }
}

export function fetchLiveGame(
  appid: number, region: RegionCode, lang: StoreLang, opts?: StoreOpts,
): Promise<LiveResult | null> {
  return memoLive(appid, region, lang, opts, false);
}

function memoLive(
  appid: number, region: RegionCode, lang: StoreLang, opts: StoreOpts | undefined, skipItems: boolean,
): Promise<LiveResult | null> {
  const key = `${appid}:${region}:${lang}${skipItems ? ':lite' : ""}`;
  const hit = liveMemo.get(key);
  if (hit) return hit;
  const p = loadLive(appid, region, lang, opts, skipItems);
  liveMemo.set(key, p);
  // failures are not remembered, so a retry can succeed
  void p.then((r) => { if (r === null && liveMemo.get(key) === p) liveMemo.delete(key); });
  return p;
}

export function isLiveEligible(game: LiveGame, price: PriceEntry | null): boolean {
  return game.isFree || game.comingSoon || price !== null;
}

export async function searchStore(
  term: string, region: RegionCode, lang: StoreLang, opts?: StoreOpts,
): Promise<StoreHit[]> {
  let items: SearchItem[];
  try {
    const url = `https://store.steampowered.com/api/storesearch/?term=${encodeURIComponent(term)}&l=${lang}&cc=${region.toUpperCase()}`;
    const body = await getJson<{ items?: SearchItem[] }>(url, opts);
    items = (body?.items ?? []).filter(
      (i) => i?.type === 'app' && typeof i.id === 'number' && typeof i.name === 'string',
    );
  } catch {
    return [];
  }
  if (items.length === 0) return [];
  const toHit = (i: SearchItem, tags: string[], price: PriceEntry | null, currency: string | null): StoreHit => ({
    appid: i.id as number,
    name: i.name as string,
    image: i.tiny_image ?? `https://cdn.cloudflare.steamstatic.com/steam/apps/${i.id}/header.jpg`,
    price,
    currency,
    tags,
  });
  const searchCurrency = (i: SearchItem) => i.price?.currency ?? null;

  const confirmed = await getItems(items.map((i) => i.id as number), region, lang, opts);
  if (opts?.signal?.aborted) return [];
  if (confirmed) {
    const kept = items.filter((i) => {
      const info = confirmed.get(i.id as number);
      return !!info && info.isGame && !isAdultId(info.descriptors);
    });
    const names = await tagNamesFor(kept.map((i) => confirmed.get(i.id as number)!), lang, opts);
    return kept.map((i) =>
      toHit(i, names ? namesOf(confirmed.get(i.id as number)!, names) : [], priceFromSearch(i.price), searchCurrency(i)));
  }

  // GetItems is unavailable: confirm each hit through appdetails instead
  const live = await Promise.all(items.map((i) => memoLive(i.id as number, region, lang, opts, true)));
  const out: StoreHit[] = [];
  items.forEach((i, n) => {
    const r = live[n];
    if (r) out.push(toHit(i, r.game.tags, r.price ?? priceFromSearch(i.price), r.currency ?? searchCurrency(i)));
  });
  return out;
}
