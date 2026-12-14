import { Share } from 'react-native';
import type { Language } from '../i18n/strings';

/** Opens the system share sheet with the game's Steam link. Dismissals and errors are ignored. */
export async function shareGame(game: { appid: number; name: string }, lang: Language): Promise<void> {
  const url = `https://store.steampowered.com/app/${game.appid}/`;
  const message = lang === 'es' ? `Mira ${game.name} en Steam — ${url}` : `Check out ${game.name} on Steam — ${url}`;
  try {
    await Share.share({ message });
  } catch {
    // Nothing to tell the user: sharing is best effort.
  }
}
