import { describe, it, expect } from 'vitest';
import type { HttpClient } from '../src/http.js';
import { searchUrl, parseSearchAppIds, discoverAppIds } from '../src/steam/search.js';

function fakeHttp(pages: (number[] | string)[]) {
  const urls: string[] = [];
  const http: HttpClient = {
    async getJson<T>(url: string): Promise<T> {
      const page = pages[urls.length] ?? '';
      urls.push(url);
      const html = typeof page === 'string'
        ? page
        : page.map((id) => `<a data-ds-appid="${id}"></a>`).join('');
      return { success: 1, results_html: html, total_count: 9999, start: 0 } as T;
    },
    async getText(): Promise<string> {
      throw new Error('not used');
    },
  };
  return { http, urls };
}

function ids(from: number, n: number): number[] {
  return Array.from({ length: n }, (_, i) => from + i);
}

describe('search', () => {
  it('extrae appids numéricos e ignora packs', () => {
    const html = '<a data-ds-appid="10"></a><a data-ds-appid="1,2"></a><a data-ds-appid="20"></a><a data-ds-appid="10"></a>';
    expect(parseSearchAppIds(html)).toEqual([10, 20]);
  });

  it('searchUrl incluye el parámetro de cada grupo', () => {
    expect(searchUrl('new', 0, 100)).toContain('sort_by=Released_DESC');
    expect(searchUrl('sale', 100, 100)).toContain('specials=1');
    expect(searchUrl('upcoming', 0, 100)).toContain('filter=comingsoon');
    expect(searchUrl('sale', 100, 100)).toContain('start=100');
    expect(searchUrl('new', 0, 100)).toContain('category1=998&cc=us&l=english&start=0&count=100');
  });

  it('pagina hasta alcanzar limit', async () => {
    const { http, urls } = fakeHttp([ids(1, 100), ids(101, 100), ids(201, 100)]);
    const result = await discoverAppIds(http, 'new', 250);
    expect(result).toHaveLength(250);
    expect(result[249]).toBe(250);
    expect(urls).toHaveLength(3);
    expect(urls[2]).toContain('start=200');
  });

  it('se detiene cuando una página no añade ids nuevos', async () => {
    const same = ids(1, 100);
    const { http, urls } = fakeHttp([same, same, same, same]);
    const result = await discoverAppIds(http, 'new', 500);
    expect(result).toEqual(same);
    expect(urls).toHaveLength(2);
  });

  it('se detiene cuando una página no trae ids', async () => {
    const { http, urls } = fakeHttp([ids(1, 100), '', ids(500, 100)]);
    const result = await discoverAppIds(http, 'sale', 300);
    expect(result).toHaveLength(100);
    expect(urls).toHaveLength(2);
  });

  it('popular discovery alternates top sellers and best reviewed without duplicates', async () => {
    const urls: string[] = [];
    const pages: Record<string, number[]> = {
      [searchUrl('popular', 0, 100)]: [1, 2, 3],
      [searchUrl('popular-reviews', 0, 100)]: [2, 4, 5, 1],
    };
    const http: HttpClient = {
      async getJson<T>(url: string): Promise<T> {
        urls.push(url);
        const ids = pages[url] ?? [];
        const html = ids.map((id) => `<a data-ds-appid="${id}"></a>`).join('');
        return { success: 1, results_html: html, total_count: 9999, start: 0 } as T;
      },
      async getText(): Promise<string> {
        throw new Error('not used');
      },
    };
    expect(searchUrl('popular', 0, 100)).toContain('filter=topsellers');
    expect(searchUrl('popular-reviews', 0, 100)).toContain('sort_by=Reviews_DESC');
    expect(await discoverAppIds(http, 'popular', 100)).toEqual([1, 2, 4, 3, 5]);
    expect(await discoverAppIds(http, 'popular', 3)).toEqual([1, 2, 4]);
  });
});
