import { CONFIG, type IngestConfig } from './config.js';
import { createHttpClient } from './http.js';
import { runIngest, CatalogTooSmallError } from './build.js';
import { parseArgs } from './args.js';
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
    const result = await runIngest(http, state, cfg, new Date());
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
