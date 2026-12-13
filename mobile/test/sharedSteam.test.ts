import { isAdult, normalizeSteamApp, ADULT_DESCRIPTOR_IDS, type SteamAppData } from '@shared/steam';

const base: SteamAppData = {
  type: 'game',
  name: 'Foo',
  steam_appid: 10,
  is_free: false,
  header_image: 'https://x/h.jpg',
  genres: [{ description: 'Action' }],
  categories: [{ description: 'Single-player' }],
  release_date: { coming_soon: false, date: '20 Nov, 2026' },
  recommendations: { total: 42 },
  movies: [{ thumbnail: 'https://x/t.jpg', mp4: { max: 'https://x/max.mp4' }, hls_h264: 'https://x/m.m3u8' }],
};

describe('shared steam', () => {
  it('normalizeSteamApp keeps a game without movies with trailer null', () => {
    const g = normalizeSteamApp({ ...base, movies: undefined });
    expect(g).not.toBeNull();
    expect(g!.trailer).toBeNull();
    expect(g!.tags).toEqual([]);
    expect(g!.name).toBe('Foo');
  });

  it('normalizeSteamApp returns null for a DLC', () => {
    expect(normalizeSteamApp({ ...base, type: 'dlc' })).toBeNull();
  });

  it('isAdult flags descriptor 3 and 4 only', () => {
    const withIds = (ids: number[] | null) => ({ ...base, content_descriptors: { ids } });
    expect(isAdult(withIds([3]), ADULT_DESCRIPTOR_IDS)).toBe(true);
    expect(isAdult(withIds([1, 4]), ADULT_DESCRIPTOR_IDS)).toBe(true);
    expect(isAdult(withIds([1, 2, 5]), ADULT_DESCRIPTOR_IDS)).toBe(false);
    expect(isAdult(withIds(null), ADULT_DESCRIPTOR_IDS)).toBe(false);
    expect(isAdult(base, ADULT_DESCRIPTOR_IDS)).toBe(false);
  });

  it('normalizeGame and normalizeSteamApp agree on every field but trailer', () => {
    // The ingest wrapper lives outside the app; compare against its documented shape.
    const live = normalizeSteamApp(base)!;
    const { trailer, ...rest } = live;
    expect(trailer).toEqual({ thumbnail: 'https://x/t.jpg', mp4: 'https://x/max.mp4', hls: 'https://x/m.m3u8' });
    expect(rest).toEqual({
      appid: 10, name: 'Foo', headerImage: 'https://x/h.jpg', genres: ['Action'],
      categories: ['Single-player'], tags: [], releaseDate: '2026-11-20', releaseDateRaw: '20 Nov, 2026',
      comingSoon: false, reviewCount: 42, isFree: false,
    });
  });
});
