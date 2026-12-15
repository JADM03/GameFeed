import { Ionicons } from '@expo/vector-icons';
import { Pressable, StyleSheet, type StyleProp, type ViewStyle } from 'react-native';
import { useCopy } from '../settings/SettingsProvider';
import { useShareSheet, type ShareTarget } from '../social/ShareSheetProvider';

/** Opens the share sheet for a game: send it on GameFeed or use the system share sheet; works for anonymous users too. */
export function ShareButton({ game, variant = 'rail', style }: { game: ShareTarget; variant?: 'rail' | 'row'; style?: StyleProp<ViewStyle> }) {
  const copy = useCopy();
  const sheet = useShareSheet();
  return (
    <Pressable
      style={[variant === 'rail' ? styles.rail : styles.row, style]}
      onPress={() => sheet.open({ appid: game.appid, name: game.name, headerImage: game.headerImage, genres: game.genres })}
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
