import type { CatalogGame } from '@shared/catalog';

/** A Steam store game that is not in the catalog yet: its details are fetched when it gets near the screen. */
export type StoreStub = { kind: 'store'; appid: number; name: string; headerImage: string; tags: string[] };
export type FeedEntry = CatalogGame | StoreStub;

export const isStub = (e: FeedEntry): e is StoreStub => 'kind' in e && e.kind === 'store';
