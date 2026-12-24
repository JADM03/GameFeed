import { Ionicons } from '@expo/vector-icons';
import { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { FEED_CONFIG } from '../feed/config';
import { useCopy } from '../settings/SettingsProvider';

interface Props {
  genres: string[];
  doneLabel: string;
  onDone(chosen: string[]): void;
  /** Without it there is no «Not now». */
  onSkip?(): void;
}

/** Favourite genres, up to three: asked the first time the app opens, and again from Settings. */
export function GenrePicker({ genres, doneLabel, onDone, onSkip }: Props) {
  const copy = useCopy();
  const insets = useSafeAreaInsets();
  const [chosen, setChosen] = useState<string[]>([]);
  const full = chosen.length >= FEED_CONFIG.maxPickedGenres;
  const toggle = (g: string) => setChosen((c) => (
    c.includes(g) ? c.filter((x) => x !== g) : c.length < FEED_CONFIG.maxPickedGenres ? [...c, g] : c));
  const none = chosen.length === 0;
  return (
    <View style={styles.screen}>
      <ScrollView contentContainerStyle={[styles.content, { paddingTop: insets.top + 72 }]}>
        <Text style={styles.title} accessibilityRole="header">{copy.genresTitle}</Text>
        <Text style={styles.hint}>{copy.genresHint(FEED_CONFIG.maxPickedGenres)}</Text>
        <View style={styles.chips}>
          {genres.map((g) => {
            const on = chosen.includes(g);
            const disabled = full && !on;
            return (
              <Pressable
                key={g}
                style={[styles.chip, on && styles.chipOn, disabled && styles.dim]}
                onPress={() => toggle(g)}
                disabled={disabled}
                accessibilityRole="checkbox"
                accessibilityLabel={copy.genre(g)}
                accessibilityState={{ checked: on, disabled }}
              >
                {on && <Ionicons name="checkmark" size={18} color="#000" />}
                <Text style={[styles.chipText, on && styles.chipTextOn]}>{copy.genre(g)}</Text>
              </Pressable>
            );
          })}
        </View>
      </ScrollView>
      <View style={[styles.footer, { paddingBottom: insets.bottom + 16 }]}>
        <Pressable style={[styles.done, none && styles.dim]} disabled={none} onPress={() => onDone(chosen)} accessibilityRole="button" accessibilityState={{ disabled: none }}>
          <Text style={styles.doneText}>{doneLabel}</Text>
        </Pressable>
        {onSkip && (
          <Pressable style={styles.skip} onPress={onSkip} accessibilityRole="button">
            <Text style={styles.skipText}>{copy.genresSkip}</Text>
          </Pressable>
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: '#000' },
  content: { paddingHorizontal: 24, paddingBottom: 24, gap: 12 },
  title: { color: '#fff', fontSize: 28, fontWeight: '700' },
  hint: { color: 'rgba(255,255,255,0.7)', fontSize: 16, lineHeight: 22 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 12, marginTop: 16 },
  chip: { minHeight: 48, flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 20, borderRadius: 24, backgroundColor: 'rgba(255,255,255,0.14)' },
  chipOn: { backgroundColor: '#a4d007' },
  chipText: { color: '#fff', fontSize: 17, fontWeight: '600' },
  chipTextOn: { color: '#000' },
  dim: { opacity: 0.4 },
  footer: { paddingHorizontal: 24, paddingTop: 12, gap: 4 },
  done: { alignItems: 'center', paddingVertical: 14, borderRadius: 12, backgroundColor: '#a4d007' },
  doneText: { color: '#000', fontSize: 17, fontWeight: '700' },
  skip: { alignItems: 'center', paddingVertical: 14 },
  skipText: { color: 'rgba(255,255,255,0.8)', fontSize: 16, fontWeight: '600' },
});
