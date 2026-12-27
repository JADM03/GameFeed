import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useCopy, useSettings } from '../settings/SettingsProvider';
import type { ChatMessage } from '../social/chat';
import { relativeTime } from '../social/comments';
import { useMask } from '../social/useMask';
import { colors, white } from '../theme';
import { GameCard } from './GameCard';

interface Props {
  message: ChatMessage;
  mine: boolean;
  /** Show the time under the bubble (the last of a run of close messages). */
  showTime: boolean;
  onRetry(id: string): void;
  /** Holding the message reports it; only for text from the other person. */
  onReport?(message: ChatMessage): void;
}

/** One message: mine on the right in green, theirs on the left in grey; a game goes as a card. */
export function ChatBubble({ message, mine, showTime, onRetry, onReport }: Props) {
  const copy = useCopy();
  const mask = useMask();
  const report = onReport && !mine && message.kind === 'text' ? () => onReport(message) : undefined;
  const { settings } = useSettings();
  const failed = message.status === 'failed';
  return (
    <Pressable style={[styles.row, mine ? styles.rowMine : styles.rowTheirs]} onLongPress={report} delayLongPress={350} accessible={false}>
      <View
        testID={mine ? 'bubble-mine' : 'bubble-theirs'}
        accessible={report ? true : undefined}
        accessibilityActions={report ? [{ name: 'report', label: copy.report }] : undefined}
        onAccessibilityAction={report}
        style={[styles.bubble, mine ? styles.mine : styles.theirs, message.kind === 'game' && styles.gameBubble]}
      >
        {message.kind === 'game' && message.game
          ? <GameCard game={message.game} />
          : <Text style={[styles.text, mine && styles.textMine]}>{mask(message.text)}</Text>}
      </View>
      {message.status === 'sending' && <Text style={styles.meta}>{copy.chatSending}</Text>}
      {failed && (
        <Pressable onPress={() => onRetry(message.id)} accessibilityRole="button" accessibilityLabel={copy.chatRetry} hitSlop={8}>
          <Text style={styles.failed}>{`${copy.chatFailed} · ${copy.chatRetry}`}</Text>
        </Pressable>
      )}
      {showTime && !message.status && <Text style={styles.meta}>{relativeTime(message.createdAt, Date.now(), settings.language)}</Text>}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  row: { paddingHorizontal: 12, paddingVertical: 2, gap: 2 },
  rowMine: { alignItems: 'flex-end' },
  rowTheirs: { alignItems: 'flex-start' },
  bubble: { maxWidth: '80%', borderRadius: 16, paddingHorizontal: 12, paddingVertical: 8 },
  gameBubble: { padding: 4 },
  mine: { backgroundColor: colors.accent },
  theirs: { backgroundColor: '#2a2a2a' },
  text: { color: colors.white, fontSize: 15 },
  textMine: { color: colors.black },
  meta: { color: white(0.5), fontSize: 11, paddingHorizontal: 4 },
  failed: { color: colors.danger, fontSize: 12, fontWeight: '600', paddingHorizontal: 4 },
});
