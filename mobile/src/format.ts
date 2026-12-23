import type { Language } from './i18n/strings';

/** How each currency is written where it is used, so 19,99 € keeps its symbol on the right on a phone in English. */
const CURRENCY_LOCALE: Record<string, string> = {
  USD: 'en-US', GBP: 'en-GB', EUR: 'es-ES', MXN: 'es-MX', BRL: 'pt-BR', CLP: 'es-CL', COP: 'es-CO',
  PEN: 'es-PE', CAD: 'en-CA', AUD: 'en-AU', JPY: 'ja-JP', PLN: 'pl-PL',
};

/**
 * Formats an amount in cents (as Steam reports prices). Every price on screen goes through here: Steam's own text
 * places the symbol differently, and the two would not match side by side.
 */
export function formatMoney(cents: number, currency: string): string {
  try {
    return new Intl.NumberFormat(CURRENCY_LOCALE[currency] ?? 'en-US', { style: 'currency', currency }).format(cents / 100);
  } catch {
    return `${currency} ${(cents / 100).toFixed(2)}`.trim();
  }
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
