import { Linking } from 'react-native';

/** Opens a game's official Steam page: in the Steam app when the phone has it, else in the browser. */
export function openStorePage(appid: number): void {
  Linking.openURL(`https://store.steampowered.com/app/${appid}`).catch(() => {});
}
