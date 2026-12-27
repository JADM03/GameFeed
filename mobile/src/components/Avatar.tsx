import { StyleSheet, Text, View } from 'react-native';
import { colors } from '../theme';

/** Round avatar with the uppercase first letter of a username; decorative, so screen readers skip it. */
export function Avatar({ name, size = 48 }: { name: string; size?: number }) {
  return (
    <View
      style={[styles.avatar, { width: size, height: size, borderRadius: size / 2 }]}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    >
      <Text style={[styles.text, { fontSize: Math.round(size * 0.46) }]}>{name.charAt(0).toUpperCase()}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  avatar: { alignItems: 'center', justifyContent: 'center', backgroundColor: colors.accent },
  text: { color: colors.black, fontWeight: '700' },
});
