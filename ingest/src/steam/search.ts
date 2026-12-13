import type { HttpClient } from '../http.js';
import type { GameGroup } from '../../../shared/catalog.js';
import { CONFIG } from '../config.js';

const PAGE_SIZE = 100;

// 'popular' merges two listings: top sellers and best reviewed.
export type SearchSource = GameGroup | 'popular-reviews';

const GROUP_PARAM: Record<SearchSource, string> = {
  new: 'sort_by=Released_DESC',
  sale: 'specials=1',
  upcoming: 'filter=comingsoon',
  popular: 'filter=topsellers',
  'popular-reviews': 'sort_by=Reviews_DESC',
};

interface SearchResponse {
  success: number;
  results_html: string;
  total_count: number;
  start: number;
}

export function searchUrl(source: SearchSource, start: number, count: number): string {
  return (
    'https://store.steampowered.com/search/results/?infinite=1&category1=998' +
    `&cc=${CONFIG.baseCc}&l=${CONFIG.lang}&start=${start}&count=${count}&${GROUP_PARAM[source]}`
  );
}

export function parseSearchAppIds(resultsHtml: string): number[] {
  const seen = new Set<number>();
  for (const m of resultsHtml.matchAll(/data-ds-appid="(\d+)"/g)) {
    seen.add(Number(m[1]));
  }
  return [...seen];
}

async function discoverSource(http: HttpClient, source: SearchSource, limit: number): Promise<number[]> {
  const found = new Set<number>();
  for (let start = 0; found.size < limit; start += PAGE_SIZE) {
    const res = await http.getJson<SearchResponse>(searchUrl(source, start, PAGE_SIZE));
    const pageIds = parseSearchAppIds(res.results_html ?? '');
    const before = found.size;
    for (const id of pageIds) found.add(id);
    if (found.size === before) break;
  }
  return [...found].slice(0, limit);
}

// Alternates two lists (a first), dropping ids already taken.
function alternate(a: number[], b: number[], limit: number): number[] {
  const out = new Set<number>();
  for (let i = 0; i < Math.max(a.length, b.length) && out.size < limit; i++) {
    for (const id of [a[i], b[i]]) {
      if (id !== undefined && out.size < limit) out.add(id);
    }
  }
  return [...out];
}

export async function discoverAppIds(
  http: HttpClient,
  group: GameGroup,
  limit: number,
): Promise<number[]> {
  if (group !== 'popular') return discoverSource(http, group, limit);
  // Each source is paged to `limit` so the merge still reaches `limit` after duplicates.
  const top = await discoverSource(http, 'popular', limit);
  const reviewed = await discoverSource(http, 'popular-reviews', limit);
  return alternate(top, reviewed, limit);
}
