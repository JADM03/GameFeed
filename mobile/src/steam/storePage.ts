import { Linking } from 'react-native';

/** A game's official Steam page. */
export const storePageUrl = (appid: number): string => `https://store.steampowered.com/app/${appid}/`;

/** Opens a game's official Steam page: in the Steam app when the phone has it, else in the browser. */
export function openStorePage(appid: number): void {
  Linking.openURL(storePageUrl(appid)).catch(() => {});
}
