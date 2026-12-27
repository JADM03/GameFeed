import { formatMoney } from '../format';
import type { Language } from '../i18n/strings';
import type { PriceEntry } from '@shared/catalog';
import type { RegionCode } from '@shared/regions';
import { ADULT_DESCRIPTOR_IDS, ADULT_TAG_IDS, extrasOf, hasAdultTags, isAdult, ITEM_EXTRAS_REQUEST, itemDeck, itemReviews, normalizeSteamApp } from '@shared/steam';
import type { ItemExtras, LiveGame, SteamAppData } from '@shared/steam';

export interface StoreHit { appid: number; name: string; image: string; price: PriceEntry | null; currency: string | null; tags: string[]; free: boolean }
export type StoreLang = 'english' | 'spanish';
export const storeLang = (language: Language): StoreLang => (language === 'es' ? 'spanish' : 'english');
export interface StoreOpts { fetchFn?: typeof fetch; signal?: AbortSignal }
export interface LiveResult { game: LiveGame & { tags: string[] }; price: PriceEntry | null; currency: string | null }
/** What a store page came to: the game, a game that is never shown (adult), or nothing usable (unavailable, not a game, network). */
export type LiveOutcome = ({ kind: 'ok' } & LiveResult) | { kind: 'adult' } | { kind: 'failed' };

/**
 * Tags and genres are English whatever the interface language: the catalog's are English, and similarity,
 * signals and Not interested compare against them. Only prices follow the region.
 */
const DATA_LANG: StoreLang = 'english';

/** Each store request is aborted after this long. */
const STORE_TIMEOUT_MS = 8_000;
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

interface ItemInfo { tagids: number[]; descriptors: number[]; isGame: boolean; isFree: boolean; extras: ReturnType<typeof extrasOf> }
interface GetItemsResponse {
  response?: {
    store_items?: (ItemExtras & {
      appid?: number;
      type?: number | string;
      tagids?: number[];
      is_free?: boolean;
      tags?: { tagid?: number; weight?: number }[];
      content_descriptorids?: number[];
    })[];
  };
}

function getItemsUrl(appids: number[], region: RegionCode): string {
  const input = {
    ids: appids.map((appid) => ({ appid })),
    context: { language: DATA_LANG, country_code: region.toUpperCase() },
    data_request: { include_tag_count: MAX_TAGS, ...ITEM_EXTRAS_REQUEST },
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
  appids: number[], region: RegionCode, opts?: StoreOpts,
): Promise<Map<number, ItemInfo> | null> {
  try {
    const body = await getJson<GetItemsResponse>(getItemsUrl(appids, region), opts);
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
        isFree: item.is_free === true,
        extras: extrasOf(itemReviews(item), itemDeck(item)),
        isGame: item.type === undefined || item.type === 0 || item.type === 'game',
      });
    }
    return out;
  } catch {
    return null;
  }
}

let tagNameMemo: Promise<Map<number, string>> | null = null;
const liveMemo = new Map<string, Promise<LiveOutcome>>();
const detailsMemo = new Map<string, Promise<StoreDetails | null>>();

/** A memoized request is shared, so the page that asked first cannot cancel it for the others; its timeout still applies. */
const shared = (opts: StoreOpts | undefined): StoreOpts => ({ fetchFn: opts?.fetchFn });

/** Forgets every memoized tag list and live game (tests, or after a language change). */
export function clearStoreMemo(): void {
  tagNameMemo = null;
  liveMemo.clear();
  detailsMemo.clear();
}

function loadTagNames(opts?: StoreOpts): Promise<Map<number, string>> {
  let p = tagNameMemo;
  if (!p) {
    // UNVERIFIED live: this public endpoint must be checked on a device. If it fails or is empty
    // the hits are still returned, with no tags.
    p = getJson<{ tagid?: number; name?: string }[]>(`https://store.steampowered.com/tagdata/populartags/${DATA_LANG}`, opts)
      .then((list) => {
        const names = new Map<number, string>();
        for (const t of Array.isArray(list) ? list : []) {
          if (typeof t?.tagid === 'number' && typeof t.name === 'string' && t.name) names.set(t.tagid, t.name);
        }
        return names;
      });
    tagNameMemo = p;
    // do not keep a failure: the next call tries again
    p.catch(() => { if (tagNameMemo === p) tagNameMemo = null; });
  }
  return p;
}

async function tagNamesFor(
  infos: Iterable<ItemInfo>, opts?: StoreOpts,
): Promise<Map<number, string> | null> {
  let any = false;
  for (const i of infos) if (i.tagids.length > 0) { any = true; break; }
  if (!any) return new Map();
  try { return await loadTagNames(opts); } catch { return null; }
}

const namesOf = (info: ItemInfo, names: Map<number, string>): string[] =>
  info.tagids.map((id) => names.get(id)).filter((n): n is string => !!n).slice(0, MAX_TAGS);

const isAdultItem = (i: ItemInfo): boolean =>
  i.descriptors.some((id) => (ADULT_DESCRIPTOR_IDS as readonly number[]).includes(id)) || hasAdultTags(i.tagids, ADULT_TAG_IDS);

function priceFromOverview(p: SteamAppData['price_overview']): PriceEntry | null {
  if (!p) return null;
  return {
    initial: p.initial, final: p.final, discountPercent: p.discount_percent,
    formatted: formatMoney(p.final, p.currency),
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
    formatted: formatMoney(p.final, p.currency),
  };
}

async function loadLive(
  appid: number, region: RegionCode, opts: StoreOpts | undefined, skipItems: boolean,
): Promise<LiveOutcome> {
  try {
    const url = `https://store.steampowered.com/api/appdetails?appids=${appid}&cc=${region.toUpperCase()}&l=${DATA_LANG}`;
    const body = await getJson<Record<string, { success?: boolean; data?: SteamAppData } | undefined>>(url, opts);
    const entry = body?.[String(appid)];
    if (!entry?.success || !entry.data) return { kind: 'failed' };
    const data = entry.data;
    if (isAdult(data, ADULT_DESCRIPTOR_IDS)) return { kind: 'adult' };
    const game = normalizeSteamApp(data);
    if (!game) return { kind: 'failed' };
    let tags = game.genres.slice(0, MAX_TAGS);
    const items = skipItems ? null : await getItems([appid], region, opts);
    const info = items?.get(appid);
    if (info) {
      if (isAdultItem(info)) return { kind: 'adult' };
      const names = await tagNamesFor([info], opts);
      const named = names ? namesOf(info, names) : [];
      if (named.length > 0) tags = named;
    }
    return { kind: 'ok', game: { ...game, ...info?.extras, tags }, price: priceFromOverview(data.price_overview), currency: data.price_overview?.currency ?? null };
  } catch {
    return { kind: 'failed' };
  }
}

/** A game read live from the store; its tags and genres are always English, see DATA_LANG. */
export function fetchLiveGame(
  appid: number, region: RegionCode, opts?: StoreOpts,
): Promise<LiveOutcome> {
  return memoLive(appid, region, opts, false);
}

function memoLive(
  appid: number, region: RegionCode, opts: StoreOpts | undefined, skipItems: boolean,
): Promise<LiveOutcome> {
  const key = `${appid}:${region}${skipItems ? ':lite' : ''}`;
  const hit = liveMemo.get(key);
  if (hit) return hit;
  const p = loadLive(appid, region, shared(opts), skipItems);
  liveMemo.set(key, p);
  // failures are not remembered, so a retry can succeed
  void p.then((r) => { if (r.kind === 'failed' && liveMemo.get(key) === p) liveMemo.delete(key); });
  return p;
}

export interface StoreDetails {
  description: string;
  screenshots: { thumb: string; full: string }[];
  developers: string[];
  publishers: string[];
  price: PriceEntry | null;
  currency: string | null;
}

const MAX_SCREENSHOTS = 6;
const ENTITIES: Record<string, string> = { amp: '&', quot: '"', '#39': "'", lt: '<', gt: '>', nbsp: ' ' };

/** Steam descriptions carry HTML: drop the tags (a break becomes a space), decode the common entities. */
export function plainText(html: string): string {
  return html
    .replace(/<br\s*\/?>/gi, ' ')
    .replace(/<[^>]*>/g, '')
    .replace(/&(amp|quot|#39|lt|gt|nbsp);/g, (_m, name: string) => ENTITIES[name]!)
    .replace(/\s+/g, ' ')
    .trim();
}

const strings = (v: unknown): string[] =>
  Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string' && x !== '') : [];

async function loadDetails(
  appid: number, region: RegionCode, lang: StoreLang, opts: StoreOpts | undefined,
): Promise<StoreDetails | null> {
  try {
    const url = `https://store.steampowered.com/api/appdetails?appids=${appid}&cc=${region.toUpperCase()}&l=${lang}`;
    const body = await getJson<Record<string, { success?: boolean; data?: SteamAppData } | undefined>>(url, opts);
    const entry = body?.[String(appid)];
    if (!entry?.success || !entry.data) return null;
    const data = entry.data;
    const screenshots = (Array.isArray(data.screenshots) ? data.screenshots : [])
      .filter((s) => typeof s?.path_thumbnail === 'string' && typeof s.path_full === 'string')
      .slice(0, MAX_SCREENSHOTS)
      .map((s) => ({ thumb: s.path_thumbnail, full: s.path_full }));
    return {
      description: typeof data.short_description === 'string' ? plainText(data.short_description) : '',
      screenshots,
      developers: strings(data.developers),
      publishers: strings(data.publishers),
      price: priceFromOverview(data.price_overview),
      currency: data.price_overview?.currency ?? null,
    };
  } catch {
    return null;
  }
}

/** Description, screenshots, studio and regional price of one game, in the app's language and region. */
export function fetchStoreDetails(
  appid: number, region: RegionCode, lang: StoreLang, opts?: StoreOpts,
): Promise<StoreDetails | null> {
  const key = `${appid}:${region}:${lang}`;
  const hit = detailsMemo.get(key);
  if (hit) return hit;
  const p = loadDetails(appid, region, lang, shared(opts));
  detailsMemo.set(key, p);
  // only successes are remembered, so a failed fetch is retried
  void p.then((r) => { if (r === null && detailsMemo.get(key) === p) detailsMemo.delete(key); });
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
  const toHit = (i: SearchItem, tags: string[], price: PriceEntry | null, currency: string | null, free: boolean): StoreHit => ({
    appid: i.id as number,
    name: i.name as string,
    image: i.tiny_image ?? `https://cdn.cloudflare.steamstatic.com/steam/apps/${i.id}/header.jpg`,
    price,
    currency,
    tags,
    free,
  });
  const searchCurrency = (i: SearchItem) => i.price?.currency ?? null;

  const confirmed = await getItems(items.map((i) => i.id as number), region, opts);
  if (opts?.signal?.aborted) return [];
  if (confirmed) {
    const kept = items.filter((i) => {
      const info = confirmed.get(i.id as number);
      return !!info && info.isGame && !isAdultItem(info);
    });
    const names = await tagNamesFor(kept.map((i) => confirmed.get(i.id as number)!), opts);
    return kept.map((i) => {
      const info = confirmed.get(i.id as number)!;
      const price = priceFromSearch(i.price);
      return toHit(i, names ? namesOf(info, names) : [], price, searchCurrency(i), price === null && info.isFree);
    });
  }

  // GetItems is unavailable: confirm each hit through appdetails instead
  const live = await Promise.all(items.map((i) => memoLive(i.id as number, region, opts, true)));
  const out: StoreHit[] = [];
  items.forEach((i, n) => {
    const r = live[n];
    if (r.kind !== 'ok') return;
    const price = r.price ?? priceFromSearch(i.price);
    out.push(toHit(i, r.game.tags, price, r.currency ?? searchCurrency(i), price === null && r.game.isFree));
  });
  return out;
}
