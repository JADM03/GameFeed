import { CONFIG, type IngestConfig } from './config.js';
import { createHttpClient } from './http.js';
import { runIngest, CatalogTooSmallError } from './build.js';
import { parseArgs } from './args.js';
import { fetchCounts, fetchLikeCounts } from './firebase/likeCounts.js';
import { readState, writeOutputs } from './store.js';

const USAGE = 'Usage: tsx src/main.ts --data <dir> [--limit N]';

async function main(): Promise<void> {
  const args = parseArgs(process.argv.slice(2));
  if (!args) {
    console.error(USAGE);
    process.exitCode = 2;
    return;
  }
  const cfg: IngestConfig =
    args.limit === undefined
      ? CONFIG
      : {
          ...CONFIG,
          pool: { new: args.limit, sale: args.limit, upcoming: args.limit, popular: args.limit },
          minCatalog: 1,
          regions: ['us', 'es'],
        };
  try {
    const http = createHttpClient(CONFIG.http);
    const state = await readState(args.data, cfg.regions);
    const projectId = process.env.FIREBASE_PROJECT_ID;
    const apiKey = process.env.FIREBASE_WEB_API_KEY;
    const likeCounts = projectId && apiKey ? () => fetchLikeCounts(http, projectId, apiKey) : undefined;
    if (!likeCounts) console.warn('FIREBASE_PROJECT_ID / FIREBASE_WEB_API_KEY missing; keeping previous likes');
    const commentCounts = projectId && apiKey ? () => fetchCounts(http, projectId, apiKey, 'commentCounts') : undefined;
    const result = await runIngest(http, state, cfg, new Date(), Date.now, { likeCounts, commentCounts });
    await writeOutputs(args.data, result);
    console.log(
      `Ingest complete: ${result.catalog.games.length} games, regions written: ${Object.keys(result.prices).join(', ') || 'none'}`,
    );
  } catch (err) {
    if (err instanceof CatalogTooSmallError) console.error(`Aborted, nothing written: ${err.message}`);
    else console.error(`Ingest failed: ${err instanceof Error ? err.message : String(err)}`);
    process.exitCode = 1;
  }
}

await main();
