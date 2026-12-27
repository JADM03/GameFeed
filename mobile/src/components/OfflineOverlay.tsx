import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useNetwork } from '../net/NetworkProvider';
import { useCopy } from '../settings/SettingsProvider';
import { colors } from '../theme';

/** Covers the whole app while offline; what is underneath stays mounted, so it keeps its state. */
export function OfflineOverlay() {
  const { offline, retry } = useNetwork();
  const copy = useCopy();
  if (!offline) return null;
  return (
    <View style={styles.container} accessibilityViewIsModal>
      <Text style={styles.title}>{copy.offlineTitle}</Text>
      <Text style={styles.hint}>{copy.offlineHint}</Text>
      <Pressable style={styles.button} onPress={retry} accessibilityRole="button">
        <Text style={styles.buttonText}>{copy.retry}</Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, zIndex: 1000, elevation: 1000, alignItems: 'center',
    justifyContent: 'center', backgroundColor: colors.black, padding: 24,
  },
  title: { color: colors.white, fontSize: 20, fontWeight: '700', marginBottom: 8, textAlign: 'center' },
  hint: { color: '#bbb', fontSize: 15, textAlign: 'center', marginBottom: 20 },
  button: { paddingHorizontal: 20, paddingVertical: 10, borderRadius: 999, backgroundColor: colors.white },
  buttonText: { color: colors.black, fontSize: 15, fontWeight: '600' },
});
