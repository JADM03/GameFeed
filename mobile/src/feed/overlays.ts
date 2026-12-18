import { useEffect, useSyncExternalStore } from 'react';

// Sheets, dialogs and prompts that sit above the feed count themselves here, so the feed can tell that
// something is open (the phone must not rotate into full screen behind it).
let open = 0;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((fn) => fn());

/** Marks an overlay as open for as long as `isOpen` is true. */
export function useOverlayOpen(isOpen: boolean): void {
  useEffect(() => {
    if (!isOpen) return;
    open += 1;
    emit();
    return () => { open -= 1; emit(); };
  }, [isOpen]);
}

/** True while any sheet, dialog or prompt is open. */
export function useAnyOverlayOpen(): boolean {
  return useSyncExternalStore(
    (fn) => { listeners.add(fn); return () => { listeners.delete(fn); }; },
    () => open > 0,
    () => false,
  );
}
