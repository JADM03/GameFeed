import type { GameGroup } from '../../shared/catalog.js';
import { SUPPORTED_REGIONS } from '../../shared/regions.js';

export interface IngestConfig {
  regions: string[];
  baseCc: string;
  lang: string;
  pool: Record<GameGroup, number>;
  maxCatalog: number;
  minCatalog: number;
  minReviews: number;
  newUnreviewedMaxAgeDays: number;
  detailsTtlDays: number;
  priceBatch: number;
  adultDescriptorIds: number[];
  detailsDeadlineMinutes: number;
  fullPriceRefreshUtcHour: number;
  maxConsecutiveDetailFailures: number;
  http: { minIntervalMs: number; maxRetries: number; baseBackoffMs: number };
}

export const CONFIG: IngestConfig = {
  regions: [...SUPPORTED_REGIONS],
  baseCc: 'us',
  lang: 'english',
  pool: { new: 1000, sale: 1000, upcoming: 400, popular: 3000 },
  maxCatalog: 5000,
  minCatalog: 100,
  minReviews: 10,
  newUnreviewedMaxAgeDays: 30,
  detailsTtlDays: 7,
  priceBatch: 50,
  adultDescriptorIds: [3, 4],
  detailsDeadlineMinutes: 60,
  fullPriceRefreshUtcHour: 0,
  maxConsecutiveDetailFailures: 10,
  http: { minIntervalMs: 1600, maxRetries: 4, baseBackoffMs: 5000 },
};
