import { describe, it, expect, vi } from 'vitest';
import type { HttpClient } from '../src/http.js';
import { fetchCounts } from '../src/firebase/counts.js';

const DOCS = 'projects/p/databases/(default)/documents/likeCounts';
const doc = (id: string, fields: unknown) => ({ name: `${DOCS}/${id}`, fields });
const count = (n: string) => ({ count: { integerValue: n } });

function fakeHttp(pages: unknown[]) {
  const urls: string[] = [];
  const http: HttpClient = {
    async getJson<T>(url: string): Promise<T> {
      urls.push(url);
      const page = pages[urls.length - 1];
      if (page === undefined) throw new Error(`unexpected request ${url}`);
      return page as T;
    },
    async getText(): Promise<string> {
      throw new Error('not used');
    },
  };
  return { http, urls };
}

describe('fetchCounts', () => {
  it('reads every page', async () => {
    const { http, urls } = fakeHttp([
      { documents: [doc('620', count('12'))], nextPageToken: 't' },
      { documents: [doc('400', count('3'))] },
    ]);
    expect(await fetchCounts(http, 'p', 'k', 'likeCounts')).toEqual({ '620': 12, '400': 3 });
    expect(urls).toHaveLength(2);
    expect(urls[1]).toContain('pageToken=t');
    for (const u of urls) {
      expect(u).toContain('key=k');
      expect(u).toContain('pageSize=300');
      expect(u).toContain('/projects/p/databases/(default)/documents/likeCounts?');
    }
  });

  it('stops when the server repeats a page token', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { http, urls } = fakeHttp([
      { documents: [doc('620', count('12'))], nextPageToken: 't' },
      { documents: [doc('400', count('3'))], nextPageToken: 't' },
      { documents: [doc('1', count('1'))], nextPageToken: 't' },
    ]);
    expect(await fetchCounts(http, 'p', 'k', 'likeCounts')).toEqual({ '620': 12, '400': 3 });
    expect(urls).toHaveLength(2);
    expect(warn).toHaveBeenCalled();
    warn.mockRestore();
  });

  it('ignores malformed docs', async () => {
    const { http } = fakeHttp([
      {
        documents: [
          doc('abc', count('5')),
          doc('1', {}),
          doc('2', count('-4')),
          doc('3', { count: { integerValue: 'x' } }),
          doc('4', { count: { stringValue: '7' } }),
          { fields: count('9') },
          doc('620', count('12')),
        ],
      },
    ]);
    expect(await fetchCounts(http, 'p', 'k', 'likeCounts')).toEqual({ '620': 12 });
  });

  it('returns {} for an empty collection', async () => {
    const { http } = fakeHttp([{}]);
    expect(await fetchCounts(http, 'p', 'k', 'likeCounts')).toEqual({});
  });
});

describe('fetchCounts', () => {
  it('reads the commentCounts collection', async () => {
    const { http, urls } = fakeHttp([
      { documents: [{ name: 'projects/p/databases/(default)/documents/commentCounts/730', fields: count('4') }] },
    ]);
    expect(await fetchCounts(http, 'p', 'k', 'commentCounts')).toEqual({ '730': 4 });
    expect(urls[0]).toBe(
      'https://firestore.googleapis.com/v1/projects/p/databases/(default)/documents/commentCounts?pageSize=300&key=k',
    );
  });
});
