import { describe, it, expect } from 'vitest';
import type { HttpClient } from '../src/http.js';
import { fetchItemTags, fetchTagNames, itemsUrl, tagListUrl, TAG_BATCH } from '../src/steam/tags.js';

function fake(respond: (url: string) => unknown) {
  const urls: string[] = [];
  const http: HttpClient = {
    async getJson<T>(url: string): Promise<T> {
      urls.push(url);
      return respond(url) as T;
    },
    async getText(): Promise<string> {
      throw new Error('not used');
    },
  };
  return { http, urls };
}

const inputOf = (url: string) =>
  JSON.parse(decodeURIComponent(new URL(url).searchParams.get('input_json')!));

describe('tags', () => {
  it('batches GetItems by 50 and orders tags by weight', async () => {
    const ids = Array.from({ length: 120 }, (_, i) => i + 1);
    const { http, urls } = fake((url) => ({
      response: {
        store_items: inputOf(url).ids.map((x: { appid: number }) => ({
          appid: x.appid,
          tagids: [5, 7, 9],
          tags: [
            { tagid: 5, weight: 10 },
            { tagid: 7, weight: 30 },
            { tagid: 9, weight: 20 },
          ],
          content_descriptorids: x.appid === 2 ? [3] : [],
        })),
      },
    }));
    const out = await fetchItemTags(http, ids);
    expect(TAG_BATCH).toBe(50);
    expect(urls).toHaveLength(3);
    expect(inputOf(urls[0]).ids).toHaveLength(50);
    expect(inputOf(urls[2]).ids).toHaveLength(20);
    expect(inputOf(urls[0]).data_request.include_tag_count).toBe(20);
    expect(out[1].tagids).toEqual([7, 9, 5]);
    expect(out[2].descriptors).toEqual([3]);
    expect(Object.keys(out)).toHaveLength(120);
  });

  it('reads the reviews and the Steam Deck rating in the same request', async () => {
    const { http, urls } = fake(() => ({
      response: {
        store_items: [
          { appid: 1, tagids: [], reviews: { summary_filtered: { review_count: 1200, percent_positive: 96 } }, platforms: { steam_deck_compat_category: 3 } },
          { appid: 2, tagids: [], platforms: { steam_deck_compat_category: 0 } },
          { appid: 3, tagids: [], reviews: { summary_filtered: { review_count: 'x', percent_positive: 96 } }, platforms: { steam_deck_compat_category: 9 } },
          { appid: 4, tagids: [], reviews: { summary_filtered: { review_count: 0 } } },
        ],
      },
    }));
    const out = await fetchItemTags(http, [1, 2, 3, 4]);
    expect(urls).toHaveLength(1);
    expect(inputOf(urls[0]).data_request).toEqual({ include_tag_count: 20, include_reviews: true, include_platforms: true });
    expect(out[1]).toMatchObject({ reviews: { count: 1200, positive: 96 }, deck: 3 });
    for (const id of [2, 3, 4]) {
      expect(out[id].reviews).toBeNull();
      expect(out[id].deck).toBeUndefined();
    }
  });

  it('maps tag ids to names and drops unknown ids', async () => {
    const { http } = fake(() => ({
      response: { tags: [{ tagid: 1, name: 'Action' }, { tagid: 2, name: 'RPG' }, { tagid: 3 }, {}] },
    }));
    expect(await fetchTagNames(http, 'english')).toEqual({ 1: 'Action', 2: 'RPG' });
    const empty = fake(() => ({}));
    expect(await fetchTagNames(empty.http, 'english')).toEqual({});
  });

  it('appends the key only when given', () => {
    expect(tagListUrl('english')).not.toContain('key=');
    expect(tagListUrl('english', 'abc')).toMatch(/&key=abc$/);
    expect(itemsUrl([1])).not.toContain('key=');
    expect(itemsUrl([1], 'abc')).toMatch(/&key=abc$/);
  });

  it('leaves items without tag fields unconfirmed', async () => {
    const { http } = fake(() => ({
      response: { store_items: [{ appid: 1 }, { appid: 2, tagids: [] }] },
    }));
    const out = await fetchItemTags(http, [1, 2]);
    expect(out[1]).toBeUndefined();
    expect(out[2].tagids).toEqual([]);
  });
});
