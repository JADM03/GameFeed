import type { CatalogGame } from '@shared/catalog';
import type { LiveResult } from './storeApi';

/** A live store game becomes a catalog-shaped game; it only exists in this session. Without a trailer it keeps its cover. */
export function toCatalogGame(live: LiveResult['game']): CatalogGame {
  return {
    ...live, groups: [], quality: 'ok', likes: 0, comments: 0, offCatalog: true,
    trailer: live.trailer ?? { thumbnail: live.headerImage },
  };
}
