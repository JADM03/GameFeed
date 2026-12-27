import type { ReactNode } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { colors } from '../theme';
import { BackButton } from './HeaderButton';

interface Props {
  title: string;
  onBack(): void;
  /** Between the back button and the title, such as an avatar. */
  leading?: ReactNode;
  /** At the right end: the screen's own buttons. */
  children?: ReactNode;
  /** Distance from the top when the header floats over a trailer instead of taking its own space. */
  floatingTop?: number;
  /** Smaller title, for names that can be long. */
  compact?: boolean;
}

/** Back button, title and the screen's own buttons, the same on every screen. */
export function ScreenHeader({ title, onBack, leading, children, floatingTop, compact = false }: Props) {
  const floating = floatingTop !== undefined;
  return (
    <View style={[styles.header, floating && [styles.floating, { top: floatingTop }]]}>
      <BackButton onPress={onBack} onMedia={floating} />
      {leading}
      <Text style={[styles.title, compact && styles.compact]} numberOfLines={1}>{title}</Text>
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 12, height: 56 },
  floating: { position: 'absolute', left: 0, right: 0 },
  title: { flex: 1, color: colors.white, fontSize: 20, fontWeight: '700' },
  compact: { fontSize: 17 },
});
