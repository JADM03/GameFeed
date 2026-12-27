/** The Firestore SDK, loaded the first time a remote uses it (never at import time). */
export const firestore = () => require('firebase/firestore') as typeof import('firebase/firestore');

/** Milliseconds of a Firestore timestamp; null for anything else. */
export function millis(v: unknown): number | null {
  if (typeof v !== 'object' || v === null || typeof (v as { toMillis?: unknown }).toMillis !== 'function') return null;
  const n = (v as { toMillis(): number }).toMillis();
  return Number.isFinite(n) ? n : null;
}

/** Whether the security rules refused the operation. */
export const isPermissionDenied = (e: unknown): boolean => (e as { code?: unknown } | null)?.code === 'permission-denied';
