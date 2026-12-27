import type { CatalogGame } from '@shared/catalog';
import type { StyleProp, ViewStyle } from 'react-native';
import { formatCount } from '../format';
import { useCopy, useSettings } from '../settings/SettingsProvider';
import { useLikes } from '../social/LikesProvider';
import { colors } from '../theme';
import { GameButton, type GameButtonVariant } from './GameButton';

interface Props {
  game: CatalogGame;
  variant?: GameButtonVariant;
  style?: StyleProp<ViewStyle>;
  /** Replaces the plain like (the feed heart also marks «Interested» in Discover). */
  onPress?(): void;
  /** Replaces the liked state of the icon only (a heart filled by «Interested» is not a like); the label and the count follow the like. */
  filled?: boolean;
}

/** Heart with the like count. */
export function LikeButton({ game, variant = 'rail', style, onPress, filled }: Props) {
  const copy = useCopy();
  const { settings } = useSettings();
  const likes = useLikes();
  const liked = likes.isLiked(game.appid);
  const shown = filled ?? liked;
  return (
    <GameButton
      variant={variant}
      style={style}
      icon={shown ? 'heart' : 'heart-outline'}
      size={variant === 'rail' ? 24 : 20}
      color={shown ? colors.heart : colors.white}
      label={liked ? copy.unlike : copy.like}
      selected={liked}
      count={formatCount(likes.count(game), settings.language)}
      onPress={onPress ?? (() => likes.toggle(game))}
    />
  );
}
