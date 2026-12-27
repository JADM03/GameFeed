import AsyncStorage from '@react-native-async-storage/async-storage';
import { useRouter } from 'expo-router';
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { accountGate, isFullAccount } from '../auth/account';
import { useAccountDeleted, useReadySession } from '../auth/AuthProvider';
import { useToast } from '../components/Toast';
import type { KeyValueStore } from '../data/catalogClient';
import { useCopy } from '../settings/SettingsProvider';
import { targetKey, type ReportGroup, type ReportReason, type ReportTarget } from './reports';
import { firestoreReportsRemote, type ReportsRemote } from './reportsRemote';

export interface ReportsApi {
  /** Reported from this device, so it no longer shows here. */
  hidden(key: string): boolean;
  /** True with a verified account; otherwise says why, and `leave` runs before going to Settings from the notice. */
  canReport(leave?: () => void): boolean;
  /** Resolves false when it could not be sent. */
  report(target: ReportTarget, reason: ReportReason): Promise<boolean>;
  moderator: boolean;
  /** Asks once per session whether this account is a moderator. */
  checkModerator(): void;
  list(): Promise<ReportGroup[]>;
  resolve(group: ReportGroup, erase: boolean): Promise<void>;
}

export const ReportsContext = createContext<ReportsApi | null>(null);

const KEY = 'reported:v1';
const MAX_KEPT = 500;

async function loadReported(store: KeyValueStore): Promise<string[]> {
  const list: unknown = JSON.parse((await store.getItem(KEY)) ?? '[]');
  return Array.isArray(list) ? list.filter((k) => typeof k === 'string') : [];
}

interface Props {
  children: ReactNode;
  /** Defaults to Firestore, created the first time it is needed. */
  remote?: ReportsRemote;
  store?: KeyValueStore;
}

export function ReportsProvider({ children, remote, store }: Props) {
  const session = useReadySession();
  const { show } = useToast();
  const router = useRouter();
  const copy = useCopy();
  const uid = session && isFullAccount(session) ? session.uid : null;
  const remoteRef = useRef<ReportsRemote | null>(remote ?? null);
  const getRemote = useCallback(() => (remoteRef.current ??= firestoreReportsRemote()), []);
  const storeRef = useRef<KeyValueStore>(store ?? AsyncStorage);
  const [reported, setReported] = useState<string[]>([]);
  const [moderatorUid, setModeratorUid] = useState<string | null>(null);
  const asked = useRef<string | null>(null);

  useEffect(() => {
    let live = true;
    // What was reported while this loads stays.
    loadReported(storeRef.current).then((kept) => { if (live) setReported((now) => [...new Set([...kept, ...now])]); }, () => {});
    return () => { live = false; };
  }, []);

  useAccountDeleted(useCallback(() => {
    setReported([]);
    storeRef.current.removeItem(KEY).catch(() => {});
  }, []));

  const canReport = useCallback((leave?: () => void) => {
    const gate = accountGate(session);
    if (gate === 'ok') return true;
    show(gate === 'verify' ? copy.reportNeedsVerify : copy.reportNeedsAccount, {
      label: copy.settings, onPress: () => { leave?.(); router.push('/settings'); },
    });
    return false;
  }, [session, show, copy, router]);

  const report = useCallback(async (target: ReportTarget, reason: ReportReason) => {
    if (uid === null) return false;
    try {
      await getRemote().report(uid, target, reason);
    } catch {
      return false;
    }
    const key = targetKey(target);
    setReported((now) => {
      const next = [...now.filter((k) => k !== key), key].slice(-MAX_KEPT);
      storeRef.current.setItem(KEY, JSON.stringify(next)).catch(() => {});
      return next;
    });
    return true;
  }, [uid, getRemote]);

  const checkModerator = useCallback(() => {
    if (uid === null || asked.current === uid) return;
    asked.current = uid;
    getRemote().isModerator(uid).then(
      (yes) => { if (yes) setModeratorUid(uid); },
      () => { if (asked.current === uid) asked.current = null; }, // asked again the next time
    );
  }, [uid, getRemote]);

  const list = useCallback(() => getRemote().list(), [getRemote]);
  const resolve = useCallback((group: ReportGroup, erase: boolean) => getRemote().resolve(group, erase), [getRemote]);

  const api = useMemo<ReportsApi>(() => {
    const keys = new Set(reported);
    return {
      hidden: (key) => keys.has(key), canReport, report, moderator: uid !== null && moderatorUid === uid, checkModerator, list, resolve,
    };
  }, [reported, canReport, report, uid, moderatorUid, checkModerator, list, resolve]);
  return <ReportsContext.Provider value={api}>{children}</ReportsContext.Provider>;
}

export function useReports(): ReportsApi {
  const ctx = useContext(ReportsContext);
  if (!ctx) throw new Error('useReports must be used inside <ReportsProvider>');
  return ctx;
}
