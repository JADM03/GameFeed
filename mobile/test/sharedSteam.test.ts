import { hasAdultTags, isAdult, normalizeSteamApp, ADULT_DESCRIPTOR_IDS, ADULT_TAG_IDS, ADULT_TAG_NAMES, type SteamAppData } from '@shared/steam';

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

  // Players vote the tags, most voted first, and sometimes as a joke: a cozy game can carry «Hentai» in the last place.
  const others = Array.from({ length: 20 }, (_, i) => `Tag ${i}`);
  const tagged = (at: Record<number, string>) => others.map((t, i) => at[i] ?? t);
  it.each<[string, Record<number, string>, boolean]>([
    ['Hentai as the most voted tag', { 0: 'Hentai' }, true],
    ['Hentai as the eighth', { 7: 'Hentai' }, true],
    ['Hentai as the ninth', { 8: 'Hentai' }, false],
    ['Hentai last, with Sexual Content third and Nudity', { 2: 'Sexual Content', 9: 'Nudity', 19: 'Hentai' }, true],
    ['Hentai last, with Nudity second and Sexual Content', { 1: 'Nudity', 9: 'Sexual Content', 19: 'Hentai' }, true],
    ['Hentai last, with both but none among the first three', { 3: 'Sexual Content', 4: 'Nudity', 19: 'Hentai' }, false],
    ['a horror game with Sexual Content first and no Nudity', { 0: 'Sexual Content', 10: 'Hentai' }, false],
    ['Sexual Content and Nudity without Hentai', { 0: 'Sexual Content', 1: 'Nudity' }, false],
    ['none of them', {}, false],
  ])('hasAdultTags: %s', (_label, at, expected) => {
    expect(hasAdultTags(tagged(at), ADULT_TAG_NAMES)).toBe(expected);
  });

  it('hasAdultTags also reads tag ids', () => {
    expect(hasAdultTags([1, 9130, 2], ADULT_TAG_IDS)).toBe(true);
    expect(hasAdultTags([12095, 6650], ADULT_TAG_IDS)).toBe(false);
    expect(hasAdultTags([], ADULT_TAG_IDS)).toBe(false);
  });

  it('normalizeSteamApp produces the full catalog shape', () => {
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
