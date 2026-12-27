import type { StyleProp, ViewStyle } from 'react-native';
import { formatCount } from '../format';
import { useCopy, useSettings } from '../settings/SettingsProvider';
import { useComments, type CommentTarget } from '../social/CommentsProvider';
import { GameButton, type GameButtonVariant } from './GameButton';

interface Props { game: CommentTarget; variant?: GameButtonVariant; style?: StyleProp<ViewStyle> }

/** Speech bubble with the comment count that opens the comments sheet. */
export function CommentButton({ game, variant = 'rail', style }: Props) {
  const copy = useCopy();
  const { settings } = useSettings();
  const comments = useComments();
  const n = comments.countFor(game);
  return (
    <GameButton
      variant={variant}
      style={style}
      icon="chatbubble-outline"
      size={variant === 'rail' ? 22 : 20}
      label={copy.comments}
      count={n === null ? null : formatCount(n, settings.language)}
      onPress={() => comments.open(game)}
    />
  );
}
