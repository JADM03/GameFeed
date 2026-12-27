import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import type { Catalog, CatalogVersion, RegionPrices } from '../../shared/catalog.js';
import type { IngestResult, IngestState } from './build.js';
import { errMsg } from './errors.js';
import type { PriceHistory } from './history.js';

// Returns null only when the file does not exist; malformed JSON throws.
async function readJson<T>(path: string): Promise<T | null> {
  let raw: string;
  try {
    raw = await readFile(path, 'utf8');
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') return null;
    throw err;
  }
  try {
    return JSON.parse(raw) as T;
  } catch (err) {
    throw new Error(`Malformed JSON in ${path}: ${errMsg(err)}`);
  }
}

// Writes to a temp file in the same directory, then renames into place.
async function writeAtomic(path: string, content: string): Promise<void> {
  await mkdir(dirname(path), { recursive: true });
  const tmp = `${path}.${process.pid}.tmp`;
  try {
    await writeFile(tmp, content, 'utf8');
    await rename(tmp, path);
  } catch (err) {
    await rm(tmp, { force: true });
    throw err;
  }
}

async function writeJson(path: string, value: unknown): Promise<void> {
  await writeAtomic(path, JSON.stringify(value));
}

export async function readState(dataDir: string, regions: string[]): Promise<IngestState> {
  const state: IngestState = { detailsCache: {}, tagsCache: {}, history: {}, previousPrices: {}, previousLikes: {}, previousComments: {} };
  state.detailsCache =
    (await readJson<IngestState['detailsCache']>(join(dataDir, 'state/details-cache.json'))) ?? {};
  state.tagsCache =
    (await readJson<IngestState['tagsCache']>(join(dataDir, 'state/tags-cache.json'))) ?? {};
  const meta = await readJson<{ lastFullPriceRefreshAt?: unknown }>(join(dataDir, 'state/price-meta.json'));
  if (typeof meta?.lastFullPriceRefreshAt === 'string') state.lastFullPriceRefreshAt = meta.lastFullPriceRefreshAt;
  const catalog = await readJson<Partial<Catalog>>(join(dataDir, 'public/catalog.json'));
  if (typeof catalog?.likesAt === 'string') state.previousLikesAt = catalog.likesAt;
  for (const g of Array.isArray(catalog?.games) ? catalog.games : []) {
    if (typeof g?.appid === 'number' && typeof g.likes === 'number' && g.likes >= 0) state.previousLikes[String(g.appid)] = g.likes;
    if (typeof g?.appid === 'number' && typeof g.comments === 'number' && g.comments >= 0) {
      state.previousComments[String(g.appid)] = g.comments;
    }
  }
  for (const cc of regions) {
    const prices = await readJson<RegionPrices>(join(dataDir, 'public/prices', `${cc}.json`));
    if (prices) state.previousPrices[cc] = prices;
    const history = await readJson<PriceHistory>(join(dataDir, 'state/history', `${cc}.json`));
    if (history) state.history[cc] = history;
  }
  return state;
}

// Order matters: state and prices first, then the catalog, so a mid-way failure
// never leaves a new catalog next to old prices/history. The version goes last: it only announces files already written.
export async function writeOutputs(dataDir: string, result: IngestResult): Promise<void> {
  await writeAtomic(join(dataDir, '.nojekyll'), '');
  await writeJson(join(dataDir, 'state/details-cache.json'), result.state.detailsCache);
  await writeJson(join(dataDir, 'state/tags-cache.json'), result.state.tagsCache);
  if (result.state.lastFullPriceRefreshAt !== undefined) {
    await writeJson(join(dataDir, 'state/price-meta.json'), { lastFullPriceRefreshAt: result.state.lastFullPriceRefreshAt });
  }
  for (const [cc, history] of Object.entries(result.state.history)) {
    await writeJson(join(dataDir, 'state/history', `${cc}.json`), history);
  }
  for (const [cc, prices] of Object.entries(result.prices)) {
    await writeJson(join(dataDir, 'public/prices', `${cc}.json`), prices);
  }
  await writeJson(join(dataDir, 'public/catalog.json'), result.catalog);
  const version: CatalogVersion = {
    version: 1,
    catalog: result.catalog.generatedAt,
    prices: Object.fromEntries(Object.entries(result.prices).map(([cc, prices]) => [cc, prices.generatedAt])),
  };
  await writeJson(join(dataDir, 'public/version.json'), version);
}
