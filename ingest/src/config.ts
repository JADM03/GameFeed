import type { GameGroup } from '../../shared/catalog.js';

// Groups with a Steam discovery source; 'popular' is assigned later.
export type DiscoveryGroup = Exclude<GameGroup, 'popular'>;
import { SUPPORTED_REGIONS } from '../../shared/regions.js';

export interface IngestConfig {
  regions: string[];
  baseCc: string;
  lang: string;
  pool: Record<DiscoveryGroup, number>;
  maxCatalog: number;
  minCatalog: number;
  minReviews: number;
  newUnreviewedMaxAgeDays: number;
  detailsTtlDays: number;
  priceBatch: number;
  adultDescriptorIds: number[];
  detailsDeadlineMinutes: number;
  maxConsecutiveDetailFailures: number;
  http: { minIntervalMs: number; maxRetries: number; baseBackoffMs: number };
}

export const CONFIG: IngestConfig = {
  regions: [...SUPPORTED_REGIONS],
  baseCc: 'us',
  lang: 'english',
  pool: { new: 700, sale: 600, upcoming: 300 },
  maxCatalog: 1500,
  minCatalog: 100,
  minReviews: 10,
  newUnreviewedMaxAgeDays: 30,
  detailsTtlDays: 7,
  priceBatch: 50,
  adultDescriptorIds: [3, 4],
  detailsDeadlineMinutes: 75,
  maxConsecutiveDetailFailures: 10,
  http: { minIntervalMs: 1600, maxRetries: 4, baseBackoffMs: 5000 },
};
