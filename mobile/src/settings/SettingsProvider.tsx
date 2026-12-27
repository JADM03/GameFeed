import type { RegionCode } from '@shared/regions';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { getCalendars, getLocales } from 'expo-localization';
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useReadyUid } from '../auth/AuthProvider';
import type { KeyValueStore } from '../data/catalogClient';
import { isFirebaseConfigured } from '../firebase/config';
import { stringsFor, type Language, type Strings } from '../i18n/strings';
import { defaultSettings, loadSettings, reconcileSettings, saveSettings, type RemoteSettings, type Settings } from './settings';
import { firestoreSettingsRemote, type SettingsRemote } from './settingsRemote';

interface SettingsContextValue {
  settings: Settings;
  setRegion(r: RegionCode): void;
  setLanguage(l: Language): void;
  /** Saved on the device only; never written to the account. */
  setRotateToFullscreen(on: boolean): void;
  /** Saved on the device only; never written to the account. */
  setHideOffensive(on: boolean): void;
}

const SettingsContext = createContext<SettingsContextValue | null>(null);

function detectedSettings(): Settings {
  const locale = getLocales()[0];
  return defaultSettings({ timeZone: getCalendars()[0]?.timeZone, regionCode: locale?.regionCode, languageCode: locale?.languageCode });
}

/**
 * Children are not rendered until the stored settings have loaded, so the catalog never starts
 * fetching with a detected region that a stored choice is about to replace, and nothing is saved before then.
 */
export function SettingsProvider({ children, store, initial, remote }: {
  children: ReactNode;
  store?: KeyValueStore;
  initial?: Settings;
  /** Defaults to Firestore, created only when Firebase is configured and a session is ready. */
  remote?: SettingsRemote;
}) {
  const storeRef = useRef<KeyValueStore>(store ?? AsyncStorage);
  const [settings, setSettings] = useState<Settings | null>(null);
  const latest = useRef<Settings | null>(null);
  const uid = useReadyUid();
  const remoteRef = useRef<SettingsRemote | null>(remote ?? null);
  if (remoteRef.current === null && uid !== null && isFirebaseConfigured) remoteRef.current = firestoreSettingsRemote();

  useEffect(() => {
    let cancelled = false;
    const fallback = initial ?? detectedSettings();
    loadSettings(storeRef.current, fallback)
      .catch(() => fallback)
      .then((loaded) => {
        if (cancelled) return;
        latest.current = loaded;
        setSettings(loaded);
      });
    return () => { cancelled = true; };
    // initial is only the starting fallback; it is read once on mount.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const loaded = settings !== null;

  // Once per session that becomes ready: read users/{uid} first, then write only what the account lacks.
  // A failed read writes nothing and is retried with the next session.
  const syncedUid = useRef<string | null>(null);
  useEffect(() => {
    const remote = remoteRef.current;
    if (uid === null || remote === null || !loaded) return;
    let cancelled = false;
    remote.load(uid).then(async (cloud) => {
      if (cancelled || !latest.current) return;
      const { next, push } = reconcileSettings(latest.current, cloud);
      const changed = JSON.stringify(next) !== JSON.stringify(latest.current);
      latest.current = next;
      if (changed) {
        setSettings(next);
        saveSettings(storeRef.current, next).catch(() => {});
      }
      syncedUid.current = uid;
      if (push) await remote.save(uid, push as Required<RemoteSettings>);
    }).catch(() => {});
    return () => { cancelled = true; };
  }, [uid, loaded]);

  const apply = useCallback((patch: Partial<Settings>) => {
    if (!latest.current) return;
    const previous = latest.current;
    const next = { ...previous, ...patch };
    latest.current = next;
    setSettings(next);
    saveSettings(storeRef.current, next).catch(() => {});
    const remote = remoteRef.current;
    const remoteChanged = next.region !== previous.region || next.language !== previous.language
      || next.regionChosen !== previous.regionChosen || next.languageChosen !== previous.languageChosen;
    if (remoteChanged && remote !== null && uid !== null && syncedUid.current === uid) {
      remote.save(uid, {
        region: next.region, language: next.language, regionChosen: next.regionChosen,
        languageChosen: next.languageChosen,
      }).catch(() => {});
    }
  }, [uid]);
  const setRegion = useCallback((region: RegionCode) => apply({ region, regionChosen: true }), [apply]);
  const setLanguage = useCallback((language: Language) => apply({ language, languageChosen: true }), [apply]);
  const setRotateToFullscreen = useCallback((rotateToFullscreen: boolean) => apply({ rotateToFullscreen }), [apply]);
  const setHideOffensive = useCallback((hideOffensive: boolean) => apply({ hideOffensive }), [apply]);
  const value = useMemo(
    () => (settings ? { settings, setRegion, setLanguage, setRotateToFullscreen, setHideOffensive } : null),
    [settings, setRegion, setLanguage, setRotateToFullscreen, setHideOffensive],
  );

  if (!value) return null;
  return <SettingsContext.Provider value={value}>{children}</SettingsContext.Provider>;
}

export function useSettings(): SettingsContextValue {
  const ctx = useContext(SettingsContext);
  if (!ctx) throw new Error('useSettings must be used inside <SettingsProvider>');
  return ctx;
}

export function useCopy(): Strings {
  return stringsFor(useSettings().settings.language);
}
