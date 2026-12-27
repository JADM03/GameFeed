import NetInfo from '@react-native-community/netinfo';
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';

interface NetState { isConnected: boolean | null; isInternetReachable: boolean | null }

export interface NetSource {
  subscribe(cb: (s: NetState) => void): () => void;
  refresh(): Promise<void>;
}

interface NetworkValue {
  offline: boolean;
  retry(): void;
  onReconnect(cb: () => void): () => void;
}

const GRACE_MS = 1500;

/** false means no network; null (unknown) counts as connected. */
export function isOffline(s: NetState): boolean {
  return s.isConnected === false || s.isInternetReachable === false;
}

const netInfoSource: NetSource = {
  subscribe: (cb) => NetInfo.addEventListener(cb),
  refresh: async () => { await NetInfo.refresh(); },
};

const ONLINE: NetworkValue = { offline: false, retry: () => {}, onReconnect: () => () => {} };
const NetworkContext = createContext<NetworkValue>(ONLINE);

/**
 * `offline` turns true only after the network has been gone for graceMs, so a short blip never shows the
 * overlay; it turns false at once when the network returns, and then the reconnect listeners run.
 */
export function NetworkProvider({ children, source = netInfoSource, graceMs = GRACE_MS }: {
  children: ReactNode;
  source?: NetSource;
  graceMs?: number;
}) {
  const [offline, setOffline] = useState(false);
  const down = useRef(false);
  const listeners = useRef(new Set<() => void>());
  const sourceRef = useRef(source);
  sourceRef.current = source;

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | null = null;
    let first = true;
    const unsubscribe = source.subscribe((s) => {
      const isFirst = first;
      first = false;
      if (isOffline(s)) {
        down.current = true;
        // Opening the app without a network shows the overlay at once; the grace only covers a drop afterwards.
        if (isFirst) { setOffline(true); return; }
        if (timer === null) timer = setTimeout(() => { timer = null; setOffline(true); }, graceMs);
        return;
      }
      if (timer !== null) { clearTimeout(timer); timer = null; }
      setOffline(false);
      if (down.current) {
        down.current = false;
        [...listeners.current].forEach((cb) => cb());
      }
    });
    return () => {
      if (timer !== null) clearTimeout(timer);
      unsubscribe();
    };
  }, [source, graceMs]);

  const retry = useCallback(() => { sourceRef.current.refresh().catch(() => {}); }, []);
  const onReconnect = useCallback((cb: () => void) => {
    listeners.current.add(cb);
    return () => { listeners.current.delete(cb); };
  }, []);
  const value = useMemo(() => ({ offline, retry, onReconnect }), [offline, retry, onReconnect]);
  return <NetworkContext.Provider value={value}>{children}</NetworkContext.Provider>;
}

/** Outside a NetworkProvider the network is assumed to be there. */
export function useNetwork(): NetworkValue {
  return useContext(NetworkContext);
}
