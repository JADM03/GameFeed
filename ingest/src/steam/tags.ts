import { ITEM_EXTRAS_REQUEST, itemDeck, itemReviews, type DeckRating, type ItemExtras, type ItemReviews } from '../../../shared/steam.js';
import type { HttpClient } from '../http.js';

export const TAG_BATCH = 50;
export const TAGS_PER_GAME = 20;

export interface ItemTags {
  tagids: number[];
  descriptors: number[];
  /** null: Steam answered and gave no usable reviews. */
  reviews: ItemReviews | null;
  deck?: DeckRating;
}

interface TagListResponse {
  response?: { tags?: { tagid?: number; name?: string }[] };
}

interface GetItemsResponse {
  response?: {
    store_items?: (ItemExtras & {
      appid?: number;
      tagids?: number[];
      tags?: { tagid?: number; weight?: number }[];
      content_descriptorids?: number[];
    })[];
  };
}

const withKey = (url: string, key?: string): string =>
  key ? `${url}&key=${encodeURIComponent(key)}` : url;

export function tagListUrl(lang: string, key?: string): string {
  return withKey(
    `https://api.steampowered.com/IStoreService/GetTagList/v1/?language=${encodeURIComponent(lang)}`,
    key,
  );
}

export function itemsUrl(appids: number[], key?: string): string {
  const input = {
    ids: appids.map((appid) => ({ appid })),
    context: { language: 'english', country_code: 'US' },
    data_request: { include_tag_count: TAGS_PER_GAME, ...ITEM_EXTRAS_REQUEST },
  };
  return withKey(
    `https://api.steampowered.com/IStoreBrowseService/GetItems/v1/?input_json=${encodeURIComponent(JSON.stringify(input))}`,
    key,
  );
}

export async function fetchTagNames(
  http: HttpClient,
  lang: string,
  key?: string,
): Promise<Record<number, string>> {
  const res = await http.getJson<TagListResponse>(tagListUrl(lang, key));
  const names: Record<number, string> = {};
  for (const t of res?.response?.tags ?? []) {
    if (typeof t?.tagid === 'number' && typeof t.name === 'string' && t.name) names[t.tagid] = t.name;
  }
  return names;
}

function orderedTagIds(item: StoreItem): number[] {
  const weighted = (item.tags ?? []).filter((t) => typeof t?.tagid === 'number');
  if (weighted.length > 0) {
    // stable sort keeps Steam's order for equal weights
    return [...weighted].sort((a, b) => (b.weight ?? 0) - (a.weight ?? 0)).map((t) => t.tagid as number);
  }
  return Array.isArray(item.tagids) ? item.tagids.filter((n) => typeof n === 'number') : [];
}

type StoreItem = NonNullable<NonNullable<GetItemsResponse['response']>['store_items']>[number];

export async function fetchItemTags(
  http: HttpClient,
  appids: number[],
  key?: string,
): Promise<Record<number, ItemTags>> {
  const out: Record<number, ItemTags> = {};
  for (let i = 0; i < appids.length; i += TAG_BATCH) {
    const chunk = appids.slice(i, i + TAG_BATCH);
    const res = await http.getJson<GetItemsResponse>(itemsUrl(chunk, key));
    for (const item of res?.response?.store_items ?? []) {
      if (typeof item?.appid !== 'number') continue;
      // neither field present: Steam gave no tag data, so leave it unconfirmed
      if (item.tags === undefined && item.tagids === undefined) continue;
      const deck = itemDeck(item);
      out[item.appid] = {
        tagids: orderedTagIds(item).slice(0, TAGS_PER_GAME),
        descriptors: Array.isArray(item.content_descriptorids) ? item.content_descriptorids : [],
        reviews: itemReviews(item),
        ...(deck !== undefined ? { deck } : {}),
      };
    }
  }
  return out;
}
