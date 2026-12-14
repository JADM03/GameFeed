import { Ionicons } from '@expo/vector-icons';
import { Pressable, StyleSheet, type StyleProp, type ViewStyle } from 'react-native';
import { useCopy, useSettings } from '../settings/SettingsProvider';
import { shareGame } from '../social/share';

/** Opens the system share sheet for a game; works for anonymous users too. */
export function ShareButton({ game, variant = 'rail', style }: { game: { appid: number; name: string }; variant?: 'rail' | 'row'; style?: StyleProp<ViewStyle> }) {
  const copy = useCopy();
  const { settings } = useSettings();
  return (
    <Pressable
      style={[variant === 'rail' ? styles.rail : styles.row, style]}
      onPress={() => { void shareGame(game, settings.language); }}
      accessibilityRole="button"
      accessibilityLabel={copy.share}
      hitSlop={8}
    >
      <Ionicons name="share-outline" size={variant === 'rail' ? 26 : 22} color="#fff" />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  rail: { width: 48, height: 48, borderRadius: 24, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(0,0,0,0.35)' },
  row: { alignItems: 'center', justifyContent: 'center', paddingHorizontal: 14, paddingVertical: 14, borderRadius: 12, backgroundColor: 'rgba(255,255,255,0.18)' },
});
