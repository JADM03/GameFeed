import { describe, it, expect } from 'vitest';
import { CONFIG } from '../src/config.js';
import { isAdult, classifyQuality } from '../src/filters.js';
import type { SteamAppData, GameDetails } from '../src/steam/details.js';

const base: SteamAppData = {
  type: 'game',
  name: 'Foo',
  steam_appid: 10,
  is_free: false,
  header_image: 'h',
  release_date: { coming_soon: false, date: '1 Nov, 2026' },
};

const g: GameDetails = {
  appid: 10,
  name: 'Foo',
  headerImage: 'h',
  genres: [],
  categories: [],
  tags: [],
  releaseDate: '2026-11-01',
  releaseDateRaw: '1 Nov, 2026',
  comingSoon: false,
  reviewCount: 0,
  isFree: false,
  trailer: { mp4: 'm', thumbnail: 't' },
};

describe('filters', () => {
  it('isAdult con descriptor 3 o 4', () => {
    expect(isAdult({ ...base, content_descriptors: { ids: [1, 3] } }, [3, 4])).toBe(true);
    expect(isAdult({ ...base, content_descriptors: { ids: null } }, [3, 4])).toBe(false);
    expect(isAdult(base, [3, 4])).toBe(false);
  });
  it('classifyQuality', () => {
    const now = new Date('2026-12-01');
    expect(classifyQuality({ ...g, reviewCount: 10 }, ['sale'], now, CONFIG)).toBe('ok');
    expect(classifyQuality({ ...g, reviewCount: 0, releaseDate: '2026-11-15' }, ['new'], now, CONFIG)).toBe('new-unreviewed');
    expect(classifyQuality({ ...g, reviewCount: 0, releaseDate: '2026-09-01' }, ['new'], now, CONFIG)).toBeNull();
    expect(classifyQuality({ ...g, reviewCount: 3 }, ['sale'], now, CONFIG)).toBeNull();
    expect(classifyQuality({ ...g, reviewCount: 3, releaseDate: '2026-11-15' }, ['popular'], now, CONFIG)).toBeNull();
    expect(classifyQuality({ ...g, reviewCount: 10 }, ['popular'], now, CONFIG)).toBe('ok');
    expect(classifyQuality({ ...g, reviewCount: 0 }, ['upcoming'], now, CONFIG)).toBe('ok');
  });
  it('classifyQuality: límite de 30 días y fecha nula', () => {
    const now = new Date('2026-12-01');
    expect(classifyQuality({ ...g, releaseDate: '2026-11-01' }, ['new'], now, CONFIG)).toBe('new-unreviewed');
    expect(classifyQuality({ ...g, releaseDate: '2026-10-31' }, ['new'], now, CONFIG)).toBeNull();
    expect(classifyQuality({ ...g, releaseDate: null }, ['new'], now, CONFIG)).toBeNull();
  });
});
