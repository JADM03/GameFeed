import { getLocales } from 'expo-localization';
import type { Language } from './i18n/strings';

/** Formats an amount in cents (as Steam reports prices); the locale defaults to the device's. */
export function formatMoney(cents: number, currency: string, locale?: string): string {
  const tag = locale ?? getLocales()[0]?.languageTag ?? 'en-US';
  return new Intl.NumberFormat(tag, { style: 'currency', currency }).format(cents / 100);
}

/** Playback speed label in the app language: 0.5 -> '0.5x' (en) or '0,5x' (es). */
export function formatSpeed(speed: number, language: string): string {
  return `${new Intl.NumberFormat(language).format(speed)}x`;
}

/** Short count for the heart button: 999, 1.2K / 1,2 K, 3.4M / 3,4 M (en / es). */
export function formatCount(n: number, lang: Language): string {
  const [value, suffix] = n >= 1_000_000 ? [n / 1_000_000, 'M'] : n >= 1_000 ? [n / 1_000, 'K'] : [n, ''];
  if (!suffix) return String(n);
  const text = (Math.floor(value * 10) / 10).toFixed(1).replace(/\.0$/, '');
  return lang === 'es' ? `${text.replace('.', ',')} ${suffix}` : `${text}${suffix}`;
}
