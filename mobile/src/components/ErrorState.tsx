import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useCopy } from '../settings/SettingsProvider';
import { colors } from '../theme';

export function ErrorState({ onRetry }: { onRetry(): void }) {
  const copy = useCopy();
  return (
    <View style={styles.container}>
      <Text style={styles.message}>{copy.loadError}</Text>
      <Pressable style={styles.button} onPress={onRetry} accessibilityRole="button">
        <Text style={styles.buttonText}>{copy.retry}</Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.black, padding: 24 },
  message: { color: colors.white, fontSize: 16, textAlign: 'center', marginBottom: 16 },
  button: { paddingHorizontal: 20, paddingVertical: 10, borderRadius: 999, backgroundColor: colors.white },
  buttonText: { color: colors.black, fontSize: 15, fontWeight: '600' },
});
