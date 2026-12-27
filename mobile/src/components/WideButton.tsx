import { Ionicons } from '@expo/vector-icons';
import { Pressable, StyleSheet, Text, type StyleProp, type ViewStyle } from 'react-native';
import { colors } from '../theme';

interface Props {
  label: string;
  onPress(): void;
  icon?: React.ComponentProps<typeof Ionicons>['name'];
  disabled?: boolean;
  style?: StyleProp<ViewStyle>;
}

/** Full-width green button for a screen's main action. */
export function WideButton({ label, onPress, icon, disabled, style }: Props) {
  return (
    <Pressable
      style={[styles.button, disabled && styles.disabled, style]}
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={disabled === undefined ? undefined : { disabled }}
    >
      {icon && <Ionicons name={icon} size={22} color={colors.black} />}
      <Text style={styles.label}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  button: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, paddingVertical: 14, borderRadius: 12,
    backgroundColor: colors.accent,
  },
  disabled: { opacity: 0.4 },
  label: { color: colors.black, fontSize: 17, fontWeight: '700' },
});
