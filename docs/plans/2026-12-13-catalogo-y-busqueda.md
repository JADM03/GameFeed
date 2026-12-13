# Catálogo de 5.000 juegos y búsqueda en vivo — Implementation Plan

> Steps use checkbox (`- [ ]`) syntax for tracking. Each task ends with a passing test run and a commit.

**Goal:** The ingest publishes up to 5,000 games with community tags and a new `popular` group. The app stores the catalog as a file, adds a «Populares» category with less weight in «Para ti», searches the Steam store live, and opens a search feed (tapped game or typed query, then similar games by tags) that can show games outside the catalog.

**Architecture:**
- Steam normalization moves to `shared/` so the ingest and the app turn a Steam `appdetails` payload into the same `CatalogGame`.
- The ingest gains a discovery source, a tags phase (`IStoreBrowseService/GetItems` + `IStoreService/GetTagList`) and a cheaper price refresh.
- The app gains a small Steam client, a similarity ranker and a search feed. The search feed reuses `FeedView`/`FeedList` with a list entry type that can also be a not-yet-loaded store game.

**Tech Stack:** Node 22 + TypeScript + Vitest (ingest); React Native + Expo SDK 58, expo-router, TypeScript strict, Jest (app); `expo-file-system` (new, bundled in Expo Go).

**Spec:** `docs/specs/2026-12-13-catalogo-y-busqueda-design.md`

## Global Constraints

- Coste 0: GitHub Actions, GitHub Pages y Firebase Spark. Sin servidores propios ni Cloud Functions. Firebase y sus reglas no cambian.
- Expo Go (SDK 58). The only new dependency is `expo-file-system` at the bundled version `~58.0.17`, installed with `EXPO_OFFLINE=1 npx expo install expo-file-system` (api.expo.dev is blocked). The lockfile diff is limited to it.
- The catalog stays a single JSON file. `maxCatalog: 5000`.
- The ingest keeps 1.6 s between Steam calls and a 120 min job. The whole run targets ≤ ~100 min.
- Adult content: games with Steam content descriptors 3 or 4 never appear, not in the catalog, the live search or the search feed.
- Without a Steam response, search works on the catalog alone with no visible error.
- Tags: English names, at most 20 per game, ordered by weight; `[]` when unknown.
- UI strings in English and Spanish. «Populares» / «Popular». The store section title is «En Steam» / «On Steam».
- TypeScript strict. Conventional English commits without trailers. No mention anywhere (code, docs, commits) that an AI or assistant took part.
- App tests: `cd mobile && npx jest` and `npx tsc --noEmit`. Ingest: `cd ingest && npm test` and `npx tsc --noEmit`.

## Review Focus

1. **Fast typing.** A response for "ha" arriving after the one for "hades" must not replace the newer results (Task 8 test `drops a stale store response`).
2. **Steam's adult games.** A store result that `GetItems` reports with descriptor 3 or 4, or that `GetItems` fails to confirm, must not be listed (Task 7 test `filters adult and unconfirmed results`).
3. **Store game without a trailer, or not sold in the region, tapped in mode A.** It shows its page («No disponible en tu región» or the no-trailer page), and the feed continues with similar games (Task 10 test `unavailable tapped game still opens its page and similar games follow`).
4. **Ingest while the catalog is still filling.** The first runs with 5,000 targets must not trip `minCatalog` nor overrun the time budget: uncached details wait for the next run (Task 2 test `a deadline-limited run still publishes the cached games`).
5. **Old cache in AsyncStorage on the first start after the update.** The app starts from it once, moves it to the file and deletes the old keys. It does not show an error or download twice (Task 5 test `migrates the AsyncStorage cache to the file store`).

---

### Task 1: Shared Steam normalization and the `tags` field

**Files:**
- Create: `shared/steam.ts`
- Modify: `shared/catalog.ts`, `ingest/src/steam/details.ts`, `ingest/src/filters.ts`, `ingest/src/build.ts`
- Test: `ingest/test/details.test.ts`, `ingest/test/filters.test.ts`, `mobile/test/sharedSteam.test.ts` (new)

**Interfaces:**
- Produces, in `shared/steam.ts` (type-only imports from `./catalog.js`, so Metro, Jest and NodeNext all resolve it):
  - `interface SteamAppData` (moved unchanged, plus optional `price_overview?: { currency: string; initial: number; final: number; discount_percent: number; final_formatted: string }`);
  - `parseSteamDate(raw: string): string | null`;
  - `isAdult(data: SteamAppData, adultIds: readonly number[]): boolean`;
  - `ADULT_DESCRIPTOR_IDS = [3, 4] as const`;
  - `type LiveGame = Omit<CatalogGame, 'groups' | 'quality' | 'trailer'> & { trailer: Trailer | null }`;
  - `normalizeSteamApp(data: SteamAppData): LiveGame | null` (null only when `type !== 'game'`; `tags: []`; `trailer: null` when there is no usable movie).
- Produces, in `shared/catalog.ts`: `CatalogGame.tags: string[]` and `GameGroup = 'new' | 'sale' | 'upcoming' | 'popular'`.
- `ingest/src/steam/details.ts` keeps `normalizeGame(data): GameDetails | null`, built on `normalizeSteamApp` and still returning null without a trailer. `projectAppData` keeps `price_overview` out of the cache.

- [ ] **Step 1: Write the failing tests**
  - `ingest/test/details.test.ts`: the existing `normalizeGame` cases still pass, and each result has `tags: []`.
  - `mobile/test/sharedSteam.test.ts`:
    - `normalizeSteamApp keeps a game without movies with trailer null`;
    - `normalizeSteamApp returns null for a DLC`;
    - `isAdult flags descriptor 3 and 4 only`;
    - `normalizeGame and normalizeSteamApp agree on every field but trailer` (the same fixture through both).
- [ ] **Step 2: Run them and see them fail** — `cd mobile && npx jest test/sharedSteam.test.ts` fails with "Cannot find module '@shared/steam'".
- [ ] **Step 3: Implement** the move. The ingest imports from `../../shared/steam.js`. `isAdult` in `ingest/src/filters.ts` becomes a re-export. Every place that builds a `CatalogGame` (ingest build, test fixtures) sets `tags`.
- [ ] **Step 4: Run** `cd ingest && npm test && npx tsc --noEmit`, then `cd mobile && npx jest && npx tsc --noEmit`. All pass.
- [ ] **Step 5: Commit** `refactor: share steam normalization and add catalog tags`.

### Task 2: Ingest — `popular` group and 5,000 games

**Files:**
- Modify: `ingest/src/config.ts`, `ingest/src/steam/search.ts`, `ingest/src/build.ts`
- Test: `ingest/test/search.test.ts`, `ingest/test/build.test.ts`

**Interfaces:**
- Consumes: `GameGroup` with `'popular'` (Task 1).
- Produces:
  - `CONFIG.maxCatalog = 5000`;
  - `CONFIG.pool = { new: 1000, sale: 1000, upcoming: 400, popular: 3000 }`;
  - `discoverAppIds(http, 'popular', limit)` merges Steam's top sellers (`filter=topsellers`) and best reviewed (`sort_by=Reviews_DESC`) in alternation, without duplicates, up to `limit`;
  - `GROUPS` includes `'popular'` last in the interleave.
  - `classifyQuality` treats `popular` like `sale`: reviewed games only.

- [ ] **Step 1: Write the failing tests**
  - `search.test.ts`: `popular discovery alternates top sellers and best reviewed without duplicates` (two fake pages, expected order).
  - `build.test.ts`:
    - `popular games get the popular group and count toward maxCatalog`;
    - `a deadline-limited run still publishes the cached games`: a fake clock passes `detailsDeadlineMinutes`; cached games are published, uncached ones are skipped, and `minCatalog` holds with a cache of ≥ 100.
- [ ] **Step 2: Run** `cd ingest && npx vitest run test/search.test.ts test/build.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** as in Interfaces.
- [ ] **Step 4: Run** `cd ingest && npm test && npx tsc --noEmit`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(ingest): popular group and a 5,000-game catalog`.

### Task 3: Ingest — community tags

**Files:**
- Create: `ingest/src/steam/tags.ts`
- Modify: `ingest/src/build.ts`, `ingest/src/store.ts` (persist the tags cache), `.github/workflows/ingest.yml` (pass `STEAM_API_KEY: ${{ secrets.STEAM_API_KEY }}` to the run step; empty is fine)
- Test: `ingest/test/tags.test.ts` (new), `ingest/test/build.test.ts`, `ingest/test/store.test.ts`

**Interfaces:**
- Produces:
  - `fetchTagNames(http, lang: string, key?: string): Promise<Record<number, string>>` (from `IStoreService/GetTagList/v1`);
  - `fetchItemTags(http, appids: number[], key?: string): Promise<Record<number, { tagids: number[]; descriptors: number[] }>>` (from `IStoreBrowseService/GetItems/v1` with `data_request.include_tag_count = 20`, tags sorted by weight descending, plus `content_descriptorids`). It sends batches of `TAG_BATCH = 50`.
- `IngestState.tagsCache: Record<string, { fetchedAt: string; tags: string[] }>` lives in `state/tags-cache.json`. Its validity is `detailsTtlDays`. Entries older than `CACHE_PRUNE_DAYS` are pruned, like details.
- When set, `process.env.STEAM_API_KEY` is appended as `key=`.
- Any failure (HTTP, parse, missing names) leaves `tags: []` for the affected games, logs a warning and does not stop the run.

- [ ] **Step 1: Write the failing tests**
  - `tags.test.ts`:
    - `batches GetItems by 50 and orders tags by weight`;
    - `maps tag ids to names and drops unknown ids`;
    - `appends the key only when given`.
  - `build.test.ts`:
    - `games carry cached tags and fresh ones are fetched in batches`;
    - `a tags failure publishes games with empty tags`.
  - `store.test.ts`: `reads and writes the tags cache`.
- [ ] **Step 2: Run** `cd ingest && npx vitest run test/tags.test.ts`. Expected: FAIL with a missing module.
- [ ] **Step 3: Implement.** The tags phase runs after details, only for games selected for the catalog.
- [ ] **Step 4: Run** `cd ingest && npm test && npx tsc --noEmit`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(ingest): community tags from the steam store service`.

### Task 4: Ingest — price refresh within the time budget

**Files:**
- Modify: `ingest/src/build.ts`, `ingest/src/config.ts`
- Test: `ingest/test/build.test.ts`

**Interfaces:**
- `CONFIG.fullPriceRefreshUtcHour = 0`. The run whose `now` has UTC hour in `[0, 6)` (the first of the day under the cron `17 */6`) refreshes every paid game.
- Other runs refresh only:
  - games in the `sale` or `new` groups;
  - games on sale in the previous prices of that region;
  - games with no previous entry.
  The rest reuse the previous region entry unchanged.
- `mergeHistory` receives the merged map, so reused entries do not alter the history.
- The run logs the duration of each phase (discovery, details, tags, prices).

- [ ] **Step 1: Write the failing tests** in `build.test.ts`:
  - `a daytime run refreshes only sale, new, previously discounted and unpriced games`: count the requested appids through a fake http;
  - `the first run of the day refreshes every paid game`;
  - `reused prices leave the price history unchanged`.
- [ ] **Step 2: Run** `cd ingest && npx vitest run test/build.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** as in Interfaces.
- [ ] **Step 4: Run** `cd ingest && npm test && npx tsc --noEmit`. Expected: PASS.
- [ ] **Step 5: Commit** `perf(ingest): refresh most prices once a day`.

### Task 5: App — catalog cache as a file

**Files:**
- Create: `mobile/src/data/fileStore.ts`
- Modify: `mobile/src/data/useCatalogData.ts`, `mobile/package.json`, `mobile/package-lock.json`, `mobile/test/setup.ts` (or `mobile/__mocks__/expo-file-system.ts`: an in-memory mock)
- Test: `mobile/test/fileStore.test.ts` (new), `mobile/test/useCatalogData.test.tsx`

**Interfaces:**
- Produces: `createFileStore(dirName = 'catalog-cache'): KeyValueStore` (the existing `KeyValueStore` from `catalogClient.ts`). It keeps one file per key under the app's document directory, with the key sanitized for file names. It uses the SDK 58 `File` / `Directory` / `Paths` API.
- Produces: `migrateFromAsyncStorage(from: KeyValueStore, to: KeyValueStore, keys: string[]): Promise<void>`. It copies each present key, then removes it from `from`. A key that fails to copy is left in place.
- `useCatalogData` uses the file store by default (the `deps.store` injection stays). On first use, it migrates the keys `catalog:v1` and `prices:v1:<region>` for every supported region.

- [ ] **Step 1: Write the failing tests**
  - `fileStore.test.ts`: `stores, reads and removes values as files`; `returns null for a missing key`.
  - `useCatalogData.test.tsx`: `migrates the AsyncStorage cache to the file store`. Old keys in a fake AsyncStorage start the app in `ready` from cache, fetch once, and leave the old keys removed.
- [ ] **Step 2: Install** `cd mobile && EXPO_OFFLINE=1 npx expo install expo-file-system`. Run the tests and see them FAIL.
- [ ] **Step 3: Implement** as in Interfaces.
- [ ] **Step 4: Run** `cd mobile && npx jest && npx tsc --noEmit`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(mobile): keep the catalog cache in files`.

### Task 6: App — «Populares» category and its weight in «Para ti»

**Files:**
- Modify: `mobile/src/feed/filters.ts`, `mobile/src/feed/ranking.ts`, `mobile/src/feed/config.ts`, `mobile/src/i18n/strings.ts`, `mobile/app/category/[key].tsx` (title only, if needed)
- Test: `mobile/test/filters.test.ts`, `mobile/test/ranking.test.ts`, `mobile/test/CategoryScreen.test.tsx`

**Interfaces:**
- `FeedFilter` gains `{ kind: 'popular' }`:
  - `matchesFilter` → `game.groups.includes('popular')`;
  - `filterKey` / `parseFilterKey` use `'popular'`;
  - `buildChips` / `buildCategories` place it after `upcoming`.
- Strings: `chips.popular`: «Popular» / «Populares».
- `FEED_CONFIG.popularShare = 0.2`. In `buildBatch` with `filter.kind === 'all'`, games whose only group is `popular` take at most `Math.round(batchSize * popularShare)` places in a batch. Other filters and Discover are unaffected.

- [ ] **Step 1: Write the failing tests**
  - `filters.test.ts`: `popular filter matches the popular group and round-trips its key`.
  - `ranking.test.ts`:
    - `for you caps popular-only games at 20% of a batch with a neutral profile`;
    - `the popular category is not capped`;
    - `a game that is popular and on sale is not capped`.
  - `CategoryScreen.test.tsx`: `opens the popular category with its title`.
- [ ] **Step 2: Run** `cd mobile && npx jest test/filters.test.ts test/ranking.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** as in Interfaces.
- [ ] **Step 4: Run** `cd mobile && npx jest && npx tsc --noEmit`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(mobile): popular category with a smaller share of for you`.

### Task 7: App — Steam store client

**Files:**
- Create: `mobile/src/steam/storeApi.ts`
- Test: `mobile/test/storeApi.test.ts` (new; fake `fetch`)

**Interfaces:**
- Consumes: `normalizeSteamApp`, `isAdult`, `ADULT_DESCRIPTOR_IDS`, `LiveGame` (Task 1); `PriceEntry` (shared).
- Produces:
  - `interface StoreHit { appid: number; name: string; image: string; price: PriceEntry | null; tags: string[] }`;
  - `searchStore(term: string, region: RegionCode, lang: 'english' | 'spanish', opts?: { fetchFn?: typeof fetch; signal?: AbortSignal }): Promise<StoreHit[]>`. It calls `storesearch` (`type === 'app'` only), then one `GetItems` call for the hits, which gives the tags (≤ 20, by weight) and the descriptors. It drops hits with descriptor 3 or 4, and hits `GetItems` did not return. If `GetItems` itself fails (for example, it needs a key the app does not have), each hit is checked through `fetchLiveGame` instead (in parallel, memoized). Hits it cannot confirm are dropped, and their tags come from that result. Each request times out after 8 s.
  - `fetchLiveGame(appid: number, region: RegionCode, lang: 'english' | 'spanish', opts?): Promise<{ game: LiveGame & { tags: string[] }; price: PriceEntry | null } | null>`. It uses `appdetails` (with `cc`/`l`) plus `GetItems` for the tags (genres when that fails). It returns null on failure, for adult games and for non-games. `price` is built from `price_overview` in the `PriceEntry` shape.
  - `isLiveEligible(game: LiveGame, price: PriceEntry | null): boolean`. True when the game is free, or coming soon, or has a price.
  - A session memo `Map` makes repeated `fetchLiveGame` calls for the same appid and region resolve from memory.

- [ ] **Step 1: Write the failing tests**
  - `filters adult and unconfirmed results` (descriptor 3 dropped; a hit missing from GetItems dropped);
  - `checks hits through appdetails when GetItems fails`;
  - `drops hits that neither service confirms`;
  - `keeps only apps`;
  - `fetchLiveGame builds a LiveGame with price and tags`;
  - `fetchLiveGame falls back to genres for tags`;
  - `fetchLiveGame returns null for adult`;
  - `fetchLiveGame memoizes per appid and region`;
  - `a request times out after 8 s` (fake timers).
- [ ] **Step 2: Run** `cd mobile && npx jest test/storeApi.test.ts`. Expected: FAIL with a missing module.
- [ ] **Step 3: Implement** as in Interfaces.
- [ ] **Step 4: Run** `cd mobile && npx jest && npx tsc --noEmit`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(mobile): steam store search and live game details`.

### Task 8: App — live results in the search screen

**Files:**
- Create: `mobile/src/search/useStoreSearch.ts`
- Modify: `mobile/app/search.tsx`, `mobile/src/i18n/strings.ts`
- Test: `mobile/test/useStoreSearch.test.tsx` (new), `mobile/test/SearchScreen.test.tsx`

**Interfaces:**
- Consumes: `searchStore`, `StoreHit` (Task 7).
- Produces: `useStoreSearch(query: string, catalogIds: ReadonlySet<number>, region, lang, deps?): { hits: StoreHit[]; loading: boolean }`. It waits 300 ms of pause and needs ≥ 2 non-blank characters. It aborts and discards superseded requests, removes hits already in the catalog, and yields `[]` on error.
- Search screen:
  - below the catalog games, a «En Steam» / «On Steam» section with the hits (thumbnail, name, price);
  - tapping a catalog game or a hit pushes `/search-feed?mode=game&appid=<id>`;
  - submitting the keyboard with a non-blank query pushes `/search-feed?mode=query&q=<encoded>`;
  - categories keep opening the category feed.
  - Strings: `onSteam`.

- [ ] **Step 1: Write the failing tests**
  - `useStoreSearch.test.tsx`:
    - `waits for a 300 ms pause and 2 characters`;
    - `drops a stale store response`;
    - `removes catalog duplicates`;
    - `errors leave no hits`.
  - `SearchScreen.test.tsx`:
    - `shows On Steam hits below catalog games`;
    - `tapping a result opens the search feed for that game`;
    - `submitting opens the search feed for the query`;
    - `works with the catalog alone when the store fails`.
- [ ] **Step 2: Run** `cd mobile && npx jest test/useStoreSearch.test.tsx test/SearchScreen.test.tsx`. Expected: FAIL.
- [ ] **Step 3: Implement** as in Interfaces.
- [ ] **Step 4: Run** `cd mobile && npx jest && npx tsc --noEmit`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(mobile): live steam results in search`.

### Task 9: App — similar games ranker

**Files:**
- Create: `mobile/src/feed/similar.ts`
- Test: `mobile/test/similar.test.ts` (new)

**Interfaces:**
- Produces:
  - `interface SimilarOrigin { appid: number; tags: string[]; genres: string[] }`;
  - `similarGames(input: { origins: SimilarOrigin[]; games: CatalogGame[]; prices: RegionPrices; platform: Platform; hidden: readonly number[]; exclude: ReadonlySet<number>; rng: () => number }): CatalogGame[]`. It returns all candidates with score > 0, best first.
- Score of a candidate: the sum, over origins, of the tag overlap weighted by position. A tag at index `i` in the origin counts `1 / (1 + i)` when present in the candidate's tags. When either side has fewer than 3 tags, its genres are added as tags for this comparison only.
- Excluded: hidden, `exclude`, not `isEligible`, and the origins themselves. Candidates within 10 % of each other's score are shuffled with `rng`, bucketed by `Math.round(score * 10)`.

- [ ] **Step 1: Write the failing tests**
  - `ranks by weighted tag overlap`;
  - `falls back to genres when tags are few`;
  - `excludes hidden, excluded, ineligible games and the origins`;
  - `returns nothing for an origin without tags or genres`;
  - `shuffles only near-equal scores` (seeded rng).
- [ ] **Step 2: Run** `cd mobile && npx jest test/similar.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** as in Interfaces.
- [ ] **Step 4: Run** `cd mobile && npx jest && npx tsc --noEmit`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(mobile): similar games by community tags`.

### Task 10: App — search feed with store games

**Files:**
- Create: `mobile/app/search-feed.tsx`, `mobile/src/components/StoreGameItem.tsx`, `mobile/src/search/useSearchFeed.ts`
- Modify: `mobile/src/components/FeedList.tsx`, `mobile/src/components/FeedView.tsx`, `mobile/src/feed/useFeed.ts`, `mobile/app/_layout.tsx` (route), `mobile/src/i18n/strings.ts`
- Test: `mobile/test/SearchFeed.test.tsx` (new), `mobile/test/StoreGameItem.test.tsx` (new), `mobile/test/FeedView.test.tsx`

**Interfaces:**
- Consumes: `similarGames`, `SimilarOrigin` (Task 9); `searchStore`, `fetchLiveGame`, `isLiveEligible`, `StoreHit` (Task 7); `search()` from `src/feed/search.ts`.
- Produces:
  - `type StoreStub = { kind: 'store'; appid: number; name: string; headerImage: string; tags: string[] }`;
  - `type FeedEntry = CatalogGame | StoreStub`. `FeedList.items` becomes `FeedEntry[]` and renders `StoreGameItem` for stubs, `TrailerItem` as today otherwise.
  - `StoreGameItem({ stub, active, near, ...TrailerItem's feed props })`. When `active || near`, it calls `fetchLiveGame`:
    - eligible with a trailer → `TrailerItem` with the game, its price passed through a merged `RegionPrices` (`{...prices, prices: {...prices.prices, [appid]: price}}`);
    - no trailer → a page with image, name, price and «Ver en Steam»;
    - not eligible or failed → the same page with «No disponible en tu región» / «No disponible» (strings `notAvailableRegion`, `notAvailable`).
  - `useSearchFeed(params: { mode: 'game'; appid: number } | { mode: 'query'; q: string }, data, profile, platform): { leading: FeedEntry[]; origins: SimilarOrigin[]; ready: boolean }`:
    - mode `game`: a catalog game becomes the first entry; otherwise it is resolved through the hit cache or `fetchLiveGame` into a stub;
    - mode `query`: up to 20 entries, catalog matches first, then `searchStore` hits as stubs.
  - `useFeed` source `'search'` takes `{ leading, origins }`. The first batch is `leading` followed by the first 20 of `similarGames`; `loadMore` continues through `similarGames` in batches of 20 and returns false when they are exhausted.
  - Signals: catalog games are tracked as today. A store game is tracked once resolved, using its genres.
  - `/search-feed` reuses the category screen's shell: «←», a title that is the game name or the query, `FeedView source="search"`, and a pause when unfocused.

- [ ] **Step 1: Write the failing tests**
  - `SearchFeed.test.tsx`:
    - `mode game starts with the tapped catalog game and continues with similar games`;
    - `mode query lists catalog matches, then store matches, then similar games`;
    - `unavailable tapped game still opens its page and similar games follow`;
    - `watching in the search feed records signals for for you`;
    - `for you keeps its position after visiting the search feed`.
  - `StoreGameItem.test.tsx`:
    - `fetches details only when active or near`;
    - `plays the trailer with the live price`;
    - `shows the no-trailer page with View on Steam`;
    - `a store game can be saved and added to the cart`.
  - `FeedView.test.tsx`: the existing feeds are unchanged; `a store stub hidden with not interested leaves the list like a catalog game`.
- [ ] **Step 2: Run** `cd mobile && npx jest test/SearchFeed.test.tsx test/StoreGameItem.test.tsx`. Expected: FAIL.
- [ ] **Step 3: Implement** as in Interfaces.
- [ ] **Step 4: Run** `cd mobile && npx jest && npx tsc --noEmit`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(mobile): search feed with similar and store games`.

### Task 11: Docs and final verification

**Files:**
- Modify: `README.md`, `docs/specs/2026-12-13-catalogo-y-busqueda-design.md` (status), `docs/firebase-setup.md` only if it lists secrets (otherwise the README notes the optional `STEAM_API_KEY` secret)

- [ ] **Step 1: README:**
  - «Paquete 2 — catálogo y búsqueda» with links under «Documentos»;
  - a checked line under «Estado»;
  - the app section: «Populares», search «En Steam», the search feed;
  - the ingest section: 5,000 games, tags, prices once a day, and the optional `STEAM_API_KEY` secret with how to create it (Steam Web API key page) and where (repository Settings → Secrets → Actions).
  - Spanish, in the README's style.
- [ ] **Step 2: Spec status** → `IMPLEMENTADO (fecha)`. Record in section 10 the builder decisions taken (pool sizes, `popularShare 0.2`, `TAG_BATCH 50`, price policy).
- [ ] **Step 3: Run** `cd mobile && npx jest && npx tsc --noEmit` and `cd ingest && npm test && npx tsc --noEmit`. Expected: all pass.
- [ ] **Step 4: Commit** `docs: package 2 in the readme and spec status`.

### Prueba manual (autor, en iPhone y en GitHub)

- En GitHub → Actions → ingest → «Run workflow»: la pasada termina en menos de ~100 min y el catálogo crece. Repetir hasta que se acerque a 5.000.
- En el iPhone:
  - buscar «hades»: salen las categorías, el catálogo y «En Steam»;
  - tocar un resultado de la tienda: tráiler y parecidos;
  - pulsar «Buscar»: coincidencias y parecidos;
  - abrir la categoría «Populares»;
  - comprobar que en «Para ti» predominan las novedades.
