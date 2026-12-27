import { Ionicons } from '@expo/vector-icons';
import { Pressable, StyleSheet, type StyleProp, type ViewStyle } from 'react-native';
import { useCopy } from '../settings/SettingsProvider';
import { black, colors, white } from '../theme';

interface Props {
  icon: React.ComponentProps<typeof Ionicons>['name'];
  label: string;
  onPress(): void;
  size?: number;
  /** Over a trailer or a picture: a dark circle, so the icon can always be read. */
  onMedia?: boolean;
  style?: StyleProp<ViewStyle>;
}

/** Round icon button of the screen headers. */
export function HeaderButton({ icon, label, onPress, size = 22, onMedia = false, style }: Props) {
  return (
    <Pressable
      style={[styles.button, onMedia && styles.onMedia, style]}
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={label}
      hitSlop={8}
    >
      <Ionicons name={icon} size={size} color={colors.white} />
    </Pressable>
  );
}

export function BackButton(props: Pick<Props, 'onPress' | 'onMedia' | 'style'>) {
  const copy = useCopy();
  return <HeaderButton icon="chevron-back" size={24} label={copy.back} {...props} />;
}

const styles = StyleSheet.create({
  button: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center', backgroundColor: white(0.12) },
  onMedia: { backgroundColor: black(0.5) },
});
