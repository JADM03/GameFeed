import { Ionicons } from '@expo/vector-icons';
import type { CatalogGame } from '@shared/catalog';
import { Pressable, StyleSheet } from 'react-native';
import { useSaved } from '../saved/SavedProvider';
import { useCopy } from '../settings/SettingsProvider';
import { useSaveAction } from './FolderSheet';

/** Round side button that saves or unsaves a game. Its own Pressable, so taps never reach the trailer behind it. */
export function SaveButton({ game, variant = 'rail' }: { game: CatalogGame; variant?: 'rail' | 'tile' }) {
  const copy = useCopy();
  const { isSaved } = useSaved();
  const toggle = useSaveAction();
  const saved = isSaved(game.appid);
  return (
    <Pressable
      style={variant === 'rail' ? styles.button : styles.tile}
      onPress={() => toggle(game)}
      accessibilityRole="button"
      accessibilityLabel={saved ? copy.saved : copy.save}
      accessibilityState={{ selected: saved }}
      hitSlop={8}
    >
      <Ionicons name={saved ? 'bookmark' : 'bookmark-outline'} size={variant === 'rail' ? 26 : 24} color={saved ? '#a4d007' : '#fff'} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  button: { width: 48, height: 48, borderRadius: 24, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(0,0,0,0.35)' },
  tile: { width: 48, height: 48, borderRadius: 12, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.18)' },
});
