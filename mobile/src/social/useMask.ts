import { useSettings } from '../settings/SettingsProvider';
import { maskText } from './offensive';

const asIs = (text: string) => text;

/** Covers offensive words in what other people write, unless Settings says to show them. */
export function useMask(): (text: string) => string {
  return useSettings().settings.hideOffensive ? maskText : asIs;
}
