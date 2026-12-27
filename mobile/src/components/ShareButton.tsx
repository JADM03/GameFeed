import type { StyleProp, ViewStyle } from 'react-native';
import { useCopy } from '../settings/SettingsProvider';
import { useShareSheet, type ShareTarget } from '../social/ShareSheetProvider';
import { GameButton, type GameButtonVariant } from './GameButton';

interface Props { game: ShareTarget; variant?: GameButtonVariant; style?: StyleProp<ViewStyle> }

/** Opens the share sheet for a game: send it on GameFeed or use the system share sheet; works for anonymous users too. */
export function ShareButton({ game, variant = 'rail', style }: Props) {
  const copy = useCopy();
  const sheet = useShareSheet();
  return (
    <GameButton
      variant={variant}
      style={style}
      icon="share-outline"
      size={variant === 'rail' ? 26 : 24}
      label={copy.share}
      onPress={() => sheet.open({ appid: game.appid, name: game.name, headerImage: game.headerImage, genres: game.genres })}
    />
  );
}
