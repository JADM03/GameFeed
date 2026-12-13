import { describe, it, expect } from 'vitest';
import { normalizeSteamApp } from '../../shared/steam.js';
import type { HttpClient } from '../src/http.js';
import {
  detailsUrl,
  fetchAppDetails,
  normalizeGame,
  parseSteamDate,
  type SteamAppData,
} from '../src/steam/details.js';

const base: SteamAppData = {
  type: 'game',
  name: 'Foo',
  steam_appid: 10,
  is_free: false,
  header_image: 'https://x/h.jpg',
  genres: [{ description: 'Action' }, { description: 'Indie' }],
  categories: [{ description: 'Single-player' }],
  release_date: { coming_soon: false, date: '20 Nov, 2026' },
  recommendations: { total: 42 },
  content_descriptors: { ids: [] },
  movies: [
    { thumbnail: 'https://x/other.jpg', mp4: { '480': 'https://x/other.mp4' } },
    { highlight: true, thumbnail: 'https://x/t.jpg', mp4: { '480': 'https://x/480.mp4', max: 'https://x/max.mp4' } },
  ],
};

function fakeHttp(body: unknown) {
  const urls: string[] = [];
  const http: HttpClient = {
    async getJson<T>(url: string): Promise<T> {
      urls.push(url);
      return body as T;
    },
    async getText(): Promise<string> {
      throw new Error('not used');
    },
  };
  return { http, urls };
}

describe('details', () => {
  it('normalizeGame and normalizeSteamApp agree on every field but trailer', () => {
    const { trailer: a, ...fromGame } = normalizeGame(base)!;
    const { trailer: b, ...fromApp } = normalizeSteamApp(base)!;
    expect(fromGame).toEqual(fromApp);
    expect(a).toEqual(b);
  });
  it('normaliza un juego con tráiler mp4', () => {
    expect(normalizeGame(base)).toMatchObject({
      appid: 10,
      name: 'Foo',
      genres: ['Action', 'Indie'],
      tags: [],
      trailer: { mp4: 'https://x/max.mp4', thumbnail: 'https://x/t.jpg' },
      reviewCount: 42,
      releaseDate: '2026-11-20',
    });
  });
  it('acepta tráiler solo HLS', () => {
    expect(normalizeGame({ ...base, movies: [{ thumbnail: 't', hls_h264: 'https://x/m.m3u8' }] })!.trailer.hls).toBe('https://x/m.m3u8');
  });
  it('usa mp4 480 si no hay max y la primera película si no hay highlight', () => {
    const g = normalizeGame({ ...base, movies: [{ thumbnail: 't', mp4: { '480': 'https://x/480.mp4' } }] });
    expect(g!.trailer.mp4).toBe('https://x/480.mp4');
  });
  it('descarta sin tráiler o sin mp4/hls', () => {
    expect(normalizeGame({ ...base, movies: [] })).toBeNull();
    expect(normalizeGame({ ...base, movies: undefined })).toBeNull();
    expect(normalizeGame({ ...base, movies: [{ thumbnail: 't' }] })).toBeNull();
  });
  it('descarta lo que no es juego', () => {
    expect(normalizeGame({ ...base, type: 'dlc' })).toBeNull();
  });
  it('reviewCount es 0 sin recommendations', () => {
    expect(normalizeGame({ ...base, recommendations: undefined })!.reviewCount).toBe(0);
  });
  it('detailsUrl usa cc e idioma de la config', () => {
    expect(detailsUrl(10)).toBe('https://store.steampowered.com/api/appdetails?appids=10&cc=us&l=english');
  });
  it('fetchAppDetails devuelve data si success', async () => {
    const { http, urls } = fakeHttp({ '10': { success: true, data: base } });
    expect(await fetchAppDetails(http, 10)).toEqual(base);
    expect(urls[0]).toBe(detailsUrl(10));
  });
  it('fetchAppDetails recorta el payload al subconjunto SteamAppData', async () => {
    const fat = {
      ...base,
      required_age: 18,
      detailed_description: 'x'.repeat(100),
      pc_requirements: { minimum: 'a' },
      screenshots: [{ id: 1 }],
      movies: [
        { id: 7, name: 'T', highlight: true, thumbnail: 'https://x/t.jpg', webm: { max: 'https://x/w.webm' }, mp4: { max: 'https://x/max.mp4', '480': 'https://x/480.mp4', '1080': 'nope' }, hls_h264: 'https://x/m.m3u8' },
      ],
    };
    const { http } = fakeHttp({ '10': { success: true, data: fat } });
    const out = (await fetchAppDetails(http, 10))!;
    expect(Object.keys(out).sort()).toEqual(
      ['type', 'name', 'steam_appid', 'is_free', 'header_image', 'genres', 'categories', 'release_date', 'recommendations', 'content_descriptors', 'required_age', 'movies'].sort(),
    );
    expect(Object.keys(out.movies![0]!).sort()).toEqual(['highlight', 'hls_h264', 'mp4', 'thumbnail']);
    expect(out.movies![0]).not.toHaveProperty('webm');
    expect(out.movies![0]!.mp4).toEqual({ max: 'https://x/max.mp4', '480': 'https://x/480.mp4' });
  });
  it('fetchAppDetails drops price_overview from the cached data', async () => {
    const withPrice = { ...base, price_overview: { currency: 'USD', initial: 1000, final: 500, discount_percent: 50 } };
    const { http } = fakeHttp({ '10': { success: true, data: withPrice } });
    const out = (await fetchAppDetails(http, 10))!;
    expect(out).not.toHaveProperty('price_overview');
  });
  it('fetchAppDetails devuelve null si success es false', async () => {
    const { http } = fakeHttp({ '10': { success: false } });
    expect(await fetchAppDetails(http, 10)).toBeNull();
  });
  it('parseSteamDate', () => {
    expect(parseSteamDate('1 Dec, 2026')).toBe('2026-12-01');
    expect(parseSteamDate('Dec 1, 2026')).toBe('2026-12-01');
    expect(parseSteamDate('Coming soon')).toBeNull();
    expect(parseSteamDate('Q1 2027')).toBeNull();
    expect(parseSteamDate('31 Feb, 2026')).toBeNull();
  });
});
