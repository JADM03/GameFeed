import type { CatalogGame } from '../../../shared/catalog.js';
import { normalizeSteamApp, type SteamAppData } from '../../../shared/steam.js';
import type { HttpClient } from '../http.js';
import { CONFIG } from '../config.js';

export type { SteamAppData };
export { parseSteamDate } from '../../../shared/steam.js';

export type GameDetails = Omit<CatalogGame, 'groups' | 'quality' | 'likes' | 'comments'>;

interface AppDetailsEntry {
  success: boolean;
  data?: SteamAppData;
}

export function detailsUrl(appid: number): string {
  return `https://store.steampowered.com/api/appdetails?appids=${appid}&cc=${CONFIG.baseCc}&l=${CONFIG.lang}`;
}

export async function fetchAppDetails(
  http: HttpClient,
  appid: number,
): Promise<SteamAppData | null> {
  const res = await http.getJson<Record<string, AppDetailsEntry | undefined>>(detailsUrl(appid));
  const entry = res[String(appid)];
  if (!entry || !entry.success || !entry.data) return null;
  return projectAppData(entry.data);
}

// Keeps only the fields the ingest uses, so the details cache stays small.
function projectAppData(raw: SteamAppData): SteamAppData {
  const out: SteamAppData = {
    type: raw.type,
    name: raw.name,
    steam_appid: raw.steam_appid,
    is_free: raw.is_free,
    header_image: raw.header_image,
    genres: raw.genres,
    categories: raw.categories,
    release_date: raw.release_date,
    recommendations: raw.recommendations,
    content_descriptors: raw.content_descriptors,
    required_age: raw.required_age,
  };
  if (raw.movies) {
    out.movies = raw.movies.map((mv) => {
      const m: NonNullable<SteamAppData['movies']>[number] = {
        highlight: mv.highlight,
        thumbnail: mv.thumbnail,
        hls_h264: mv.hls_h264,
      };
      if (mv.mp4) {
        const mp4: Record<string, string> = {};
        if (mv.mp4.max !== undefined) mp4.max = mv.mp4.max;
        if (mv.mp4['480'] !== undefined) mp4['480'] = mv.mp4['480'];
        m.mp4 = mp4;
      }
      return m;
    });
  }
  return out;
}

export function normalizeGame(data: SteamAppData): GameDetails | null {
  const live = normalizeSteamApp(data);
  if (!live || !live.trailer) return null;
  return { ...live, trailer: live.trailer };
}
