import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useCopy } from '../settings/SettingsProvider';
import { colors, white } from '../theme';

/** The messages could not be loaded: says so and offers another try. Sits above whatever had loaded before. */
export function ChatLoadError({ onRetry }: { onRetry(): void }) {
  const copy = useCopy();
  return (
    <View style={styles.box}>
      <Text style={styles.text} accessibilityLiveRegion="polite">{copy.chatLoadError}</Text>
      <Pressable style={styles.button} onPress={onRetry} accessibilityRole="button" accessibilityLabel={copy.retry} hitSlop={8}>
        <Text style={styles.buttonText}>{copy.retry}</Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  box: { alignItems: 'center', gap: 12, paddingVertical: 24, paddingHorizontal: 24 },
  text: { color: white(0.7), fontSize: 15, textAlign: 'center' },
  button: { paddingHorizontal: 16, paddingVertical: 8, borderRadius: 999, backgroundColor: white(0.18) },
  buttonText: { color: colors.white, fontSize: 14, fontWeight: '600' },
});
