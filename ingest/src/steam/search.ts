import type { HttpClient } from '../http.js';
import { CONFIG, type DiscoveryGroup } from '../config.js';

const PAGE_SIZE = 100;

const GROUP_PARAM: Record<DiscoveryGroup, string> = {
  new: 'sort_by=Released_DESC',
  sale: 'specials=1',
  upcoming: 'filter=comingsoon',
};

interface SearchResponse {
  success: number;
  results_html: string;
  total_count: number;
  start: number;
}

export function searchUrl(group: DiscoveryGroup, start: number, count: number): string {
  return (
    'https://store.steampowered.com/search/results/?infinite=1&category1=998' +
    `&cc=${CONFIG.baseCc}&l=${CONFIG.lang}&start=${start}&count=${count}&${GROUP_PARAM[group]}`
  );
}

export function parseSearchAppIds(resultsHtml: string): number[] {
  const seen = new Set<number>();
  for (const m of resultsHtml.matchAll(/data-ds-appid="(\d+)"/g)) {
    seen.add(Number(m[1]));
  }
  return [...seen];
}

export async function discoverAppIds(
  http: HttpClient,
  group: DiscoveryGroup,
  limit: number,
): Promise<number[]> {
  const found = new Set<number>();
  for (let start = 0; found.size < limit; start += PAGE_SIZE) {
    const res = await http.getJson<SearchResponse>(searchUrl(group, start, PAGE_SIZE));
    const pageIds = parseSearchAppIds(res.results_html ?? '');
    const before = found.size;
    for (const id of pageIds) found.add(id);
    if (found.size === before) break;
  }
  return [...found].slice(0, limit);
}
