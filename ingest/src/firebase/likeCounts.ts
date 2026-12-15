import type { HttpClient } from '../http.js';

interface CountsPage {
  documents?: { name?: unknown; fields?: { count?: { integerValue?: unknown } } }[];
  nextPageToken?: string;
}

const PAGE_SIZE = 300;

function pageUrl(projectId: string, apiKey: string, collection: string, pageToken?: string): string {
  const base =
    `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(projectId)}` +
    `/databases/(default)/documents/${collection}?pageSize=${PAGE_SIZE}&key=${encodeURIComponent(apiKey)}`;
  return pageToken ? `${base}&pageToken=${encodeURIComponent(pageToken)}` : base;
}

// Reads a public counts collection (appid -> count). Malformed documents
// are skipped; a failed request throws and the caller decides the fallback.
export async function fetchCounts(
  http: HttpClient,
  projectId: string,
  apiKey: string,
  collection: 'likeCounts' | 'commentCounts',
): Promise<Record<string, number>> {
  const counts: Record<string, number> = {};
  let token: string | undefined;
  const seen = new Set<string>();
  do {
    const page = await http.getJson<CountsPage>(pageUrl(projectId, apiKey, collection, token));
    for (const d of page.documents ?? []) {
      const id = typeof d.name === 'string' ? d.name.split('/').pop() : undefined;
      const raw = d.fields?.count?.integerValue;
      if (!id || !/^\d+$/.test(id) || typeof raw !== 'string' || !/^\d+$/.test(raw)) continue;
      counts[id] = Number(raw);
    }
    token = page.nextPageToken || undefined;
    if (token !== undefined) {
      if (seen.has(token)) {
        console.warn(`${collection}: the server repeated a page token; stopping`);
        break;
      }
      seen.add(token);
    }
  } while (token);
  return counts;
}

export function fetchLikeCounts(http: HttpClient, projectId: string, apiKey: string): Promise<Record<string, number>> {
  return fetchCounts(http, projectId, apiKey, 'likeCounts');
}
