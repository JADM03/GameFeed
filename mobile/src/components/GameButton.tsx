import { Ionicons } from '@expo/vector-icons';
import { Pressable, StyleSheet, Text, type StyleProp, type ViewStyle } from 'react-native';
import { black, colors, white } from '../theme';

/** `rail` is the round button at the side of the feed; `tile` is the square one of the details page. */
export type GameButtonVariant = 'rail' | 'tile';

interface Props {
  icon: React.ComponentProps<typeof Ionicons>['name'];
  size: number;
  color?: string;
  label: string;
  onPress(): void;
  variant?: GameButtonVariant;
  /** Only for buttons that stay on or off; screen readers announce it. */
  selected?: boolean;
  /** Small number under the icon. */
  count?: string | null;
  style?: StyleProp<ViewStyle>;
}

/** Icon button for something that can be done with a game. */
export function GameButton({ icon, size, color = colors.white, label, onPress, variant = 'rail', selected, count = null, style }: Props) {
  return (
    <Pressable
      style={[styles.button, styles[variant], style]}
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={selected === undefined ? undefined : { selected }}
      hitSlop={8}
    >
      <Ionicons name={icon} size={size} color={color} />
      {count !== null && <Text style={variant === 'rail' ? styles.railCount : styles.tileCount}>{count}</Text>}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  button: { width: 48, height: 48, alignItems: 'center', justifyContent: 'center' },
  rail: { borderRadius: 24, backgroundColor: black(0.35) },
  tile: { borderRadius: 12, backgroundColor: white(0.18) },
  railCount: { color: colors.white, fontSize: 11, fontWeight: '600', marginTop: -2 },
  tileCount: { color: colors.white, fontSize: 10, fontWeight: '600' },
});
