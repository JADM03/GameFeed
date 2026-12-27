import { Share } from 'react-native';
import type { Language } from '../i18n/strings';
import { storePageUrl } from '../steam/storePage';

/** Opens the system share sheet with the game's Steam link. Dismissals and errors are ignored. */
export async function shareGame(game: { appid: number; name: string }, lang: Language): Promise<void> {
  const url = storePageUrl(game.appid);
  const message = lang === 'es' ? `Mira ${game.name} en Steam — ${url}` : `Check out ${game.name} on Steam — ${url}`;
  try {
    await Share.share({ message });
  } catch {
    // Nothing to tell the user: sharing is best effort.
  }
}
