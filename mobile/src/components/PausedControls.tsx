import { Ionicons } from '@expo/vector-icons';
import { Pressable, StyleSheet, View } from 'react-native';
import { useCopy } from '../settings/SettingsProvider';

interface Props {
  muted: boolean;
  onToggleMute(): void;
  size?: number;
}

/** Play icon centred over a paused trailer with a round volume button below; pressing it does not reach the video. */
export function PausedControls({ muted, onToggleMute, size = 64 }: Props) {
  const copy = useCopy();
  return (
    <View style={styles.wrap}>
      <View testID="play-icon">
        <Ionicons name="play" size={size} color="rgba(255,255,255,0.8)" />
      </View>
      <Pressable
        testID="paused-mute"
        style={styles.button}
        onPress={onToggleMute}
        accessibilityRole="button"
        accessibilityLabel={muted ? copy.soundOff : copy.soundOn}
        hitSlop={8}
      >
        <Ionicons name={muted ? 'volume-mute' : 'volume-high'} size={24} color="#fff" />
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { ...StyleSheet.absoluteFill, alignItems: 'center', justifyContent: 'center', gap: 20, pointerEvents: 'box-none' },
  button: { width: 48, height: 48, borderRadius: 24, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(0,0,0,0.5)' },
});
