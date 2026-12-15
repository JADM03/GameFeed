import { createContext, useContext, useMemo, useState, type ReactNode } from 'react';

export interface ShareTarget { appid: number; name: string; headerImage?: string; genres?: string[] }

export interface ShareSheetApi {
  open(game: ShareTarget): void;
  close(): void;
  target: ShareTarget | null;
}

export const ShareSheetContext = createContext<ShareSheetApi | null>(null);

/** Holds which game the share sheet is open for; the sheet itself is mounted once at the root. */
export function ShareSheetProvider({ children }: { children: ReactNode }) {
  const [target, setTarget] = useState<ShareTarget | null>(null);
  const api = useMemo<ShareSheetApi>(() => ({ open: setTarget, close: () => setTarget(null), target }), [target]);
  return <ShareSheetContext.Provider value={api}>{children}</ShareSheetContext.Provider>;
}

export function useShareSheet(): ShareSheetApi {
  const ctx = useContext(ShareSheetContext);
  if (!ctx) throw new Error('useShareSheet must be used inside <ShareSheetProvider>');
  return ctx;
}
