import type { GameGroup, Quality } from '../../shared/catalog.js';
import type { IngestConfig } from './config.js';
import type { GameDetails } from './steam/details.js';

const DAY_MS = 86_400_000;

export { ADULT_TAG_NAMES, hasAdultTags, isAdult } from '../../shared/steam.js';

export function classifyQuality(
  game: GameDetails,
  groups: GameGroup[],
  now: Date,
  cfg: IngestConfig,
): Quality | null {
  if (groups.includes('upcoming') || game.reviewCount >= cfg.minReviews) return 'ok';
  if (groups.includes('new') && game.releaseDate) {
    const released = Date.parse(`${game.releaseDate}T00:00:00Z`);
    const ageDays = Math.floor((now.getTime() - released) / DAY_MS);
    if (ageDays <= cfg.newUnreviewedMaxAgeDays) return 'new-unreviewed';
  }
  return null;
}
