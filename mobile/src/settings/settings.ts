import { SUPPORTED_REGIONS, type RegionCode } from '@shared/regions';
import type { KeyValueStore } from '../data/catalogClient';
import { detectRegion } from '../data/region';
import { detectLanguage, type Language } from '../i18n/strings';

export interface Settings {
  version: 1;
  region: RegionCode;
  language: Language;
  /** True once the user picked the region by hand; until then it follows the device on every start. */
  regionChosen: boolean;
  /** True once the user picked the language by hand; until then it follows the device on every start. */
  languageChosen: boolean;
  /** Local only (never sent to the account): open the trailer full screen when the phone is turned sideways. */
  rotateToFullscreen: boolean;
  /** Local only: cover offensive words in names, comments and messages. */
  hideOffensive: boolean;
}

/** The settings fields stored in users/{uid}; any may be missing. */
export interface RemoteSettings {
  region?: RegionCode;
  language?: Language;
  regionChosen?: boolean;
  languageChosen?: boolean;
}

const KEY = 'settings:v1';

export const REGION_INFO: Record<RegionCode, { name: { en: string; es: string }; currency: string }> = {
  us: { name: { en: 'United States', es: 'Estados Unidos' }, currency: 'USD' },
  gb: { name: { en: 'United Kingdom', es: 'Reino Unido' }, currency: 'GBP' },
  es: { name: { en: 'Spain', es: 'España' }, currency: 'EUR' },
  mx: { name: { en: 'Mexico', es: 'México' }, currency: 'MXN' },
  br: { name: { en: 'Brazil', es: 'Brasil' }, currency: 'BRL' },
  ar: { name: { en: 'Argentina', es: 'Argentina' }, currency: 'USD' },
  cl: { name: { en: 'Chile', es: 'Chile' }, currency: 'CLP' },
  co: { name: { en: 'Colombia', es: 'Colombia' }, currency: 'COP' },
  pe: { name: { en: 'Peru', es: 'Perú' }, currency: 'PEN' },
  ca: { name: { en: 'Canada', es: 'Canadá' }, currency: 'CAD' },
  au: { name: { en: 'Australia', es: 'Australia' }, currency: 'AUD' },
  jp: { name: { en: 'Japan', es: 'Japón' }, currency: 'JPY' },
  pl: { name: { en: 'Poland', es: 'Polonia' }, currency: 'PLN' },
};

export function defaultSettings(env: { timeZone?: string | null; regionCode?: string | null; languageCode?: string | null }): Settings {
  return {
    version: 1,
    region: detectRegion({ timeZone: env.timeZone, regionCode: env.regionCode }),
    language: detectLanguage(env.languageCode),
    regionChosen: false,
    languageChosen: false,
    rotateToFullscreen: true,
    hideOffensive: true,
  };
}

export async function loadSettings(store: KeyValueStore, fallback: Settings): Promise<Settings> {
  try {
    const raw = await store.getItem(KEY);
    if (raw === null) return fallback;
    const s = JSON.parse(raw) as Partial<Settings> | null;
    if (
      !s || s.version !== 1 ||
      !(SUPPORTED_REGIONS as readonly unknown[]).includes(s.region) ||
      (s.language !== 'en' && s.language !== 'es') ||
      typeof s.regionChosen !== 'boolean'
    ) return fallback;
    const languageChosen = s.languageChosen === true;
    return {
      version: 1,
      region: s.regionChosen ? s.region! : fallback.region,
      language: languageChosen ? s.language : fallback.language,
      regionChosen: s.regionChosen,
      languageChosen,
      rotateToFullscreen: s.rotateToFullscreen !== false,
      hideOffensive: s.hideOffensive !== false,
    };
  } catch {
    return fallback;
  }
}

export async function saveSettings(store: KeyValueStore, s: Settings): Promise<void> {
  await store.setItem(KEY, JSON.stringify(s));
}

/**
 * Merges the stored settings with those in the account. A value picked by hand beats a detected one;
 * between two hand-picked values the local one wins. `push` is what must be written to the account
 * (all four fields), or null when the account is already right.
 */
export function reconcileSettings(local: Settings, remote: RemoteSettings | null): { next: Settings; push: RemoteSettings | null } {
  const region = pick(local.region, local.regionChosen, remote?.region, remote?.regionChosen === true);
  const language = pick(local.language, local.languageChosen, remote?.language, remote?.languageChosen === true);
  const next: Settings = {
    version: 1, region: region.value, regionChosen: region.chosen, language: language.value,
    languageChosen: language.chosen, rotateToFullscreen: local.rotateToFullscreen, hideOffensive: local.hideOffensive,
  };
  const push = region.write || language.write
    ? { region: next.region, language: next.language, regionChosen: next.regionChosen, languageChosen: next.languageChosen }
    : null;
  return { next, push };
}

function pick<T>(
  local: T, localChosen: boolean, cloud: T | undefined, cloudChosen: boolean,
): { value: T; chosen: boolean; write: boolean } {
  if (localChosen) return { value: local, chosen: true, write: cloud !== local || !cloudChosen };
  if (cloudChosen && cloud !== undefined) return { value: cloud, chosen: true, write: false };
  return { value: local, chosen: false, write: cloud === undefined };
}
