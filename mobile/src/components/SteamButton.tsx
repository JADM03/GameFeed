import { Ionicons } from '@expo/vector-icons';
import { Linking, Pressable, StyleSheet, Text } from 'react-native';
import { useCopy } from '../settings/SettingsProvider';

/** Opens the game's official Steam store page. `icon` is the square button of the details row; `row` is the labelled button. */
export function SteamButton({ appid, variant = 'icon' }: { appid: number; variant?: 'icon' | 'row' }) {
  const copy = useCopy();
  return (
    <Pressable
      style={variant === 'icon' ? styles.icon : styles.row}
      onPress={() => { Linking.openURL(`https://store.steampowered.com/app/${appid}`).catch(() => {}); }}
      accessibilityRole="button"
      accessibilityLabel={copy.openInSteam}
      hitSlop={8}
    >
      <Ionicons name="logo-steam" size={variant === 'icon' ? 24 : 22} color={variant === 'icon' ? '#fff' : '#000'} />
      {variant === 'row' && <Text style={styles.rowText}>{copy.openInSteam}</Text>}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  icon: { width: 48, height: 48, borderRadius: 12, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.18)' },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, paddingVertical: 14, borderRadius: 12, backgroundColor: '#a4d007' },
  rowText: { color: '#000', fontSize: 17, fontWeight: '700' },
});
