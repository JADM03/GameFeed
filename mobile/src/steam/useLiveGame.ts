import { useCallback, useEffect, useState } from 'react';
import { storeLang } from '../search/useStoreSearch';
import { useSettings } from '../settings/SettingsProvider';
import { fetchLiveGame, type LiveOutcome } from './storeApi';

/** What Steam says about a game that is not in the catalog; `outcome` is null while it loads. */
export function useLiveGame(appid: number): { outcome: LiveOutcome | null; retry(): void } {
  const { region, language } = useSettings().settings;
  const [attempt, setAttempt] = useState(0);
  const [loaded, setLoaded] = useState<{ key: string; outcome: LiveOutcome } | null>(null);
  const key = `${appid}:${region}:${attempt}`;
  useEffect(() => {
    let cancelled = false;
    fetchLiveGame(appid, region, storeLang(language))
      .catch((): LiveOutcome => ({ kind: 'failed' }))
      .then((outcome) => { if (!cancelled) setLoaded({ key, outcome }); });
    return () => { cancelled = true; };
  }, [key, appid, region, language]);
  const retry = useCallback(() => setAttempt((n) => n + 1), []);
  return { outcome: loaded?.key === key ? loaded.outcome : null, retry };
}
