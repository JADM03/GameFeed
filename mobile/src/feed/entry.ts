import type { CatalogGame } from '@shared/catalog';

/** A Steam store game that is not in the catalog yet: its details are fetched when it gets near the screen. */
export type StoreStub = {
  kind: 'store'; appid: number; name: string; headerImage: string; tags: string[];
  /** The game the user tapped: it keeps its page («Not available») when it cannot be shown; other stubs just disappear. */
  tapped?: boolean;
};
export type FeedEntry = CatalogGame | StoreStub;

export const isStub = (e: FeedEntry): e is StoreStub => 'kind' in e && e.kind === 'store';
