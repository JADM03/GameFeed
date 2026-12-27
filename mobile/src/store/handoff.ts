import type { Strings } from '../i18n/strings';
import type { StoreCartProvider } from './storeCartProvider';

type HandoffState = { appids: number[]; index: number; phase: 'game' | 'cart' };

export function startHandoff(appids: number[]): HandoffState {
  return { appids, index: 0, phase: appids.length === 0 ? 'cart' : 'game' };
}

/** Moves to the next game; after the last one, to the store's cart (where it stays). */
export function nextStep(s: HandoffState): HandoffState {
  if (s.phase === 'cart') return s;
  if (s.index + 1 < s.appids.length) return { ...s, index: s.index + 1 };
  return { ...s, phase: 'cart' };
}

export function currentUrl(s: HandoffState, p: StoreCartProvider): string {
  return s.phase === 'cart' ? p.cartUrl() : p.gamePageUrl(s.appids[s.index]);
}

export function progressLabel(s: HandoffState, t: Strings): string {
  return s.phase === 'cart' ? t.steamCart : t.gameProgress(s.index + 1, s.appids.length);
}

/** Reads the appids route param ("1,2,3" or a list of them): numeric ids only, once each, in order. */
export function parseAppids(raw: string | string[] | undefined): number[] {
  const parts = (Array.isArray(raw) ? raw : [raw ?? '']).flatMap((s) => s.split(','));
  const ids: number[] = [];
  for (const p of parts) {
    const t = p.trim();
    if (!/^\d+$/.test(t)) continue;
    const n = Number(t);
    if (n > 0 && Number.isSafeInteger(n) && !ids.includes(n)) ids.push(n);
  }
  return ids;
}
