import { Ionicons } from '@expo/vector-icons';
import { useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

interface Props<T extends string> {
  label: string;
  value: T;
  options: Array<{ value: T; label: string }>;
  onChange(v: T): void;
  testID?: string;
}

/** A settings row that shows the current choice and opens a list of options in a modal. */
export function SettingsSelect<T extends string>({ label, value, options, onChange, testID }: Props<T>) {
  const [open, setOpen] = useState(false);
  const current = options.find((o) => o.value === value);
  return (
    <>
      <Pressable
        style={styles.row}
        onPress={() => setOpen(true)}
        accessibilityRole="button"
        accessibilityLabel={label}
        accessibilityValue={{ text: current?.label ?? '' }}
        testID={testID}
      >
        <Text style={styles.label}>{label}</Text>
        <View style={styles.valueBox}>
          <Text style={styles.value} numberOfLines={1}>{current?.label ?? ''}</Text>
          <Ionicons name="chevron-down" size={18} color="rgba(255,255,255,0.6)" />
        </View>
      </Pressable>
      <Modal transparent visible={open} animationType="fade" onRequestClose={() => setOpen(false)}>
        {/* Not an element of its own: a screen reader would not reach the options. */}
        <Pressable style={styles.backdrop} accessible={false} onAccessibilityEscape={() => setOpen(false)} onPress={() => setOpen(false)} testID={testID ? `${testID}-backdrop` : undefined}>
          <View style={styles.sheet}>
            <ScrollView>
              {options.map((o) => {
                const selected = o.value === value;
                return (
                  <Pressable
                    key={o.value}
                    style={[styles.option, selected && styles.optionSelected]}
                    onPress={() => { onChange(o.value); setOpen(false); }}
                    accessibilityRole="button"
                    accessibilityLabel={o.label}
                    accessibilityState={{ selected }}
                    testID={testID ? `${testID}-option-${o.value}` : undefined}
                  >
                    <Text style={styles.optionText}>{o.label}</Text>
                    {selected && <Ionicons name="checkmark" size={20} color="#4ade80" />}
                  </Pressable>
                );
              })}
            </ScrollView>
          </View>
        </Pressable>
      </Modal>
    </>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    paddingVertical: 14, paddingHorizontal: 12, borderRadius: 10, marginTop: 24, backgroundColor: 'rgba(255,255,255,0.08)',
  },
  label: { color: '#fff', fontSize: 16, fontWeight: '700' },
  valueBox: { flexDirection: 'row', alignItems: 'center', gap: 6, flexShrink: 1, marginLeft: 12 },
  value: { color: 'rgba(255,255,255,0.8)', fontSize: 15, flexShrink: 1 },
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.6)', justifyContent: 'center', paddingHorizontal: 24 },
  sheet: { maxHeight: '75%', backgroundColor: '#1c1c1e', borderRadius: 14, padding: 8 },
  option: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    paddingVertical: 12, paddingHorizontal: 12, borderRadius: 10, marginBottom: 4,
  },
  optionSelected: { backgroundColor: 'rgba(74,222,128,0.18)' },
  optionText: { color: '#fff', fontSize: 16 },
});
