import { Ionicons } from '@expo/vector-icons';
import { Pressable, StyleSheet, View } from 'react-native';
import { useCopy } from '../settings/SettingsProvider';
import { black, colors, white } from '../theme';

interface Props {
  muted: boolean;
  onToggleMute(): void;
  size?: number;
}

/** Play icon centred over a paused trailer with a round volume button just above it; pressing it does not reach the video. */
export function PausedControls({ muted, onToggleMute, size = 64 }: Props) {
  const copy = useCopy();
  return (
    <View style={styles.wrap}>
      <View testID="play-icon">
        <Ionicons name="play" size={size} color={white(0.8)} />
      </View>
      <Pressable
        testID="paused-mute"
        style={styles.button}
        onPress={onToggleMute}
        accessibilityRole="button"
        accessibilityLabel={muted ? copy.soundOff : copy.soundOn}
        hitSlop={8}
      >
        <Ionicons name={muted ? 'volume-mute' : 'volume-high'} size={24} color={colors.white} />
      </Pressable>
    </View>
  );
}

/** Distance from the vertical centre to the button's bottom edge; clears the play icon (up to 64 pt tall, 32 from the centre). */
const BUTTON_GAP = 32 + 16;

const styles = StyleSheet.create({
  wrap: { ...StyleSheet.absoluteFill, alignItems: 'center', justifyContent: 'center', pointerEvents: 'box-none' },
  button: {
    position: 'absolute', bottom: '50%', marginBottom: BUTTON_GAP, width: 48, height: 48, borderRadius: 24,
    alignItems: 'center', justifyContent: 'center', backgroundColor: black(0.5),
  },
});
