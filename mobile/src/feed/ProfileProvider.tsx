import AsyncStorage from '@react-native-async-storage/async-storage';
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { AppState } from 'react-native';
import { useAccountDeleted } from '../auth/AuthProvider';
import type { KeyValueStore } from '../data/catalogClient';
import {
  applySignal, emptyProfile, hide as hideIn, isBlank, markSeen as markSeenIn, pickGenres, type Profile, type SignalKind,
} from './profile';
import { clearProfile, loadProfile, saveAskedGenres, saveProfile, wasAskedGenres } from './profileStore';

const SAVE_DEBOUNCE_MS = 1000;

interface ProfileContextValue {
  profile: Profile;
  /** True once the stored profile has been read (updates before that are replayed on top of it). */
  loaded: boolean;
  record(kind: SignalKind, genres: string[]): void;
  markSeen(appid: number): void;
  hide(appid: number): void;
  /** True for someone new who has not been asked which genres they like yet. */
  askGenres: boolean;
  /** Takes the genres picked by hand (none: the question was skipped) and does not ask again. */
  chooseGenres(genres: string[]): void;
}

const ProfileContext = createContext<ProfileContextValue | null>(null);

type Update = (p: Profile) => Profile;

export function ProfileProvider({ children, store }: { children: ReactNode; store?: KeyValueStore }) {
  const storeRef = useRef<KeyValueStore>(store ?? AsyncStorage);
  const [profile, setProfile] = useState<Profile>(emptyProfile);
  const [loaded, setLoaded] = useState(false);
  const [askGenres, setAskGenres] = useState(false);
  // Updates made before the stored profile has loaded are replayed on top of it.
  const pending = useRef<Update[] | null>([]);

  useEffect(() => {
    let cancelled = false;
    loadProfile(storeRef.current)
      .catch(() => emptyProfile())
      // If it cannot be known whether they were asked, they are not bothered.
      .then(async (loaded) => ({ loaded, ask: isBlank(loaded) && !(await wasAskedGenres(storeRef.current).catch(() => true)) }))
      .then(({ loaded, ask }) => {
        if (cancelled) return;
        setAskGenres(ask);
        const updates = pending.current ?? [];
        pending.current = null;
        setProfile(updates.reduce((p, u) => u(p), loaded));
        setLoaded(true);
      });
    return () => { cancelled = true; };
  }, []);

  const update = useCallback((u: Update) => {
    pending.current?.push(u);
    setProfile(u);
  }, []);

  // Debounced save; skipped until the stored profile is loaded so it is never overwritten by an empty one.
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const latest = useRef(profile);
  latest.current = profile;
  const flush = useCallback(() => {
    if (timer.current === null) return;
    clearTimeout(timer.current);
    timer.current = null;
    saveProfile(storeRef.current, latest.current).catch(() => {});
  }, []);
  useEffect(() => {
    if (pending.current !== null) return;
    if (timer.current !== null) clearTimeout(timer.current);
    timer.current = setTimeout(flush, SAVE_DEBOUNCE_MS);
  }, [profile, flush]);
  // JS timers may never fire once the app is backgrounded (iOS suspends it, Android may kill it),
  // so a pending save is written right away when the app leaves the foreground, and on unmount.
  useEffect(() => {
    const sub = AppState.addEventListener('change', (s) => { if (s !== 'active') flush(); });
    return () => { sub.remove(); flush(); };
  }, [flush]);

  const record = useCallback((kind: SignalKind, genres: string[]) => update((p) => applySignal(p, kind, genres)), [update]);
  const markSeen = useCallback((appid: number) => update((p) => markSeenIn(p, appid)), [update]);
  const hide = useCallback((appid: number) => update((p) => hideIn(p, appid)), [update]);
  const chooseGenres = useCallback((genres: string[]) => {
    if (genres.length > 0) update((p) => pickGenres(p, genres));
    setAskGenres(false);
    saveAskedGenres(storeRef.current).catch(() => {});
  }, [update]);
  // Whoever deletes the account starts again as somebody new.
  useAccountDeleted(useCallback(() => {
    update(emptyProfile);
    setAskGenres(true);
    clearProfile(storeRef.current).catch(() => {});
  }, [update]));
  const value = useMemo(
    () => ({ profile, loaded, record, markSeen, hide, askGenres, chooseGenres }),
    [profile, loaded, record, markSeen, hide, askGenres, chooseGenres],
  );

  return <ProfileContext.Provider value={value}>{children}</ProfileContext.Provider>;
}

export function useProfile(): ProfileContextValue {
  const ctx = useContext(ProfileContext);
  if (!ctx) throw new Error('useProfile must be used inside <ProfileProvider>');
  return ctx;
}
