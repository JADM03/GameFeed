import { useEffect, useState } from 'react';
import { useSettings } from '../settings/SettingsProvider';
import { fetchStoreDetails, type StoreDetails, type StoreLang } from './storeApi';

export interface StoreDetailsState { status: 'loading' | 'ready' | 'failed'; details: StoreDetails | null }

const LOADING: StoreDetailsState = { status: 'loading', details: null };

/** Steam's live description, screenshots, studio and price for a game; asks again when the game, region or language changes and drops answers to an earlier ask. */
export function useStoreDetails(appid: number): StoreDetailsState {
  const { region, language } = useSettings().settings;
  const [state, setState] = useState<StoreDetailsState>(LOADING);
  useEffect(() => {
    const ctrl = new AbortController();
    setState(LOADING);
    const lang: StoreLang = language === 'es' ? 'spanish' : 'english';
    fetchStoreDetails(appid, region, lang, { signal: ctrl.signal }).then(
      (details) => { if (!ctrl.signal.aborted) setState(details ? { status: 'ready', details } : { status: 'failed', details: null }); },
      () => { if (!ctrl.signal.aborted) setState({ status: 'failed', details: null }); },
    );
    return () => ctrl.abort();
  }, [appid, region, language]);
  return state;
}
