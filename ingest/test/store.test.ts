import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { mkdtemp, rm, readFile, mkdir, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { readState, writeOutputs } from '../src/store.js';
import type { IngestResult } from '../src/build.js';
import type { RegionPrices } from '../../shared/catalog.js';

let tmp: string;
beforeEach(async () => {
  tmp = await mkdtemp(join(tmpdir(), 'store-'));
});
afterEach(async () => {
  await rm(tmp, { recursive: true, force: true });
});

const us: RegionPrices = {
  version: 1,
  region: 'us',
  currency: 'USD',
  generatedAt: '2026-12-01T00:00:00.000Z',
  prices: { '10': { initial: 1999, final: 999, discountPercent: 50, formatted: '$9.99' } },
};

function makeResult(): IngestResult {
  return {
    catalog: { version: 1, generatedAt: '2026-12-01T00:00:00.000Z', games: [] },
    prices: { us },
    state: {
      detailsCache: { '10': { fetchedAt: '2026-12-01T00:00:00.000Z', data: null } },
      tagsCache: { '10': { fetchedAt: '2026-12-01T00:00:00.000Z', tags: ['RPG'] } },
      history: { us: {} },
      previousPrices: { us },
      previousLikes: {},
      previousComments: {},
    },
  };
}

describe('store', () => {
  it('readState devuelve estado vacío si no hay nada', async () => {
    expect(await readState(tmp, ['us'])).toEqual({ detailsCache: {}, tagsCache: {}, history: {}, previousPrices: {}, previousLikes: {}, previousComments: {} });
  });

  it('writeOutputs + readState hacen ida y vuelta', async () => {
    const result = makeResult();
    await writeOutputs(tmp, result);
    expect(JSON.parse(await readFile(join(tmp, 'public/catalog.json'), 'utf8'))).toEqual(result.catalog);
    expect(await readState(tmp, ['us'])).toEqual({ ...result.state, previousPrices: result.prices });
    expect(existsSync(join(tmp, '.nojekyll'))).toBe(true);
  });

  it('publishes the dates of the catalog and of each price file, last of all', async () => {
    const result = makeResult();
    result.catalog.generatedAt = '2026-12-02T00:00:00.000Z';
    await writeOutputs(tmp, result);
    const version = JSON.parse(await readFile(join(tmp, 'public/version.json'), 'utf8'));
    expect(version).toEqual({ version: 1, catalog: '2026-12-02T00:00:00.000Z', prices: { us: '2026-12-01T00:00:00.000Z' } });
  });

  it('keeps the old version.json when the catalog cannot be written', async () => {
    await writeOutputs(tmp, makeResult());
    const before = await readFile(join(tmp, 'public/version.json'), 'utf8');
    await rm(join(tmp, 'public/catalog.json'));
    await mkdir(join(tmp, 'public/catalog.json'), { recursive: true });
    const next = makeResult();
    next.catalog.generatedAt = '2026-12-03T00:00:00.000Z';
    await expect(writeOutputs(tmp, next)).rejects.toThrow();
    expect(await readFile(join(tmp, 'public/version.json'), 'utf8')).toBe(before);
  });

  it('reads and writes the last full price refresh stamp', async () => {
    const result = makeResult();
    result.state.lastFullPriceRefreshAt = '2026-12-01T05:00:00.000Z';
    await writeOutputs(tmp, result);
    expect((await readState(tmp, ['us'])).lastFullPriceRefreshAt).toBe('2026-12-01T05:00:00.000Z');
    expect((await readState(await mkdtemp(join(tmpdir(), 'store-')), ['us'])).lastFullPriceRefreshAt).toBeUndefined();
  });

  it('reads previous likes from the published catalog', async () => {
    const result = makeResult();
    const base = { appid: 1 } as unknown as IngestResult['catalog']['games'][number];
    result.catalog.games = [{ ...base, likes: 5 }, { ...base, appid: 2 }, { ...base, appid: 3, likes: -1 }];
    await writeOutputs(tmp, result);
    expect((await readState(tmp, ['us'])).previousLikes).toEqual({ '1': 5 });
  });

  it('reads previous comments from the published catalog', async () => {
    const result = makeResult();
    const base = { appid: 1 } as unknown as IngestResult['catalog']['games'][number];
    result.catalog.games = [
      { ...base, comments: 5 }, { ...base, appid: 2 }, { ...base, appid: 3, comments: -1 },
      { ...base, appid: 4, comments: '7' as unknown as number },
    ];
    await writeOutputs(tmp, result);
    expect((await readState(tmp, ['us'])).previousComments).toEqual({ '1': 5 });
  });

  it('reads the previous likesAt from the published catalog', async () => {
    const result = makeResult();
    await writeOutputs(tmp, result);
    expect((await readState(tmp, ['us'])).previousLikesAt).toBeUndefined();
    result.catalog.likesAt = '2026-12-01T00:00:00.000Z';
    await writeOutputs(tmp, result);
    expect((await readState(tmp, ['us'])).previousLikesAt).toBe('2026-12-01T00:00:00.000Z');
  });

  it('reads and writes the tags cache', async () => {
    const result = makeResult();
    await writeOutputs(tmp, result);
    expect(JSON.parse(await readFile(join(tmp, 'state/tags-cache.json'), 'utf8'))).toEqual(result.state.tagsCache);
    expect((await readState(tmp, ['us'])).tagsCache).toEqual(result.state.tagsCache);
  });

  it('escribe state/* en JSON compacto', async () => {
    await writeOutputs(tmp, makeResult());
    expect(await readFile(join(tmp, 'state/details-cache.json'), 'utf8')).not.toMatch(/\n/);
    expect(await readFile(join(tmp, 'state/history/us.json'), 'utf8')).not.toMatch(/\n/);
  });

  it('lanza si el JSON está malformado', async () => {
    await mkdir(join(tmp, 'state'), { recursive: true });
    await writeFile(join(tmp, 'state/details-cache.json'), '{oops');
    await expect(readState(tmp, ['us'])).rejects.toThrow();
  });

  it('no reemplaza catalog.json si falla otra escritura', async () => {
    await mkdir(join(tmp, 'public'), { recursive: true });
    await writeFile(join(tmp, 'public/catalog.json'), '{"old":true}');
    await mkdir(join(tmp, 'public/prices/us.json'), { recursive: true });
    await expect(writeOutputs(tmp, makeResult())).rejects.toThrow();
    expect(await readFile(join(tmp, 'public/catalog.json'), 'utf8')).toBe('{"old":true}');
  });
});
