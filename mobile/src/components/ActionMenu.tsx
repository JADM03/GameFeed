import { useRef } from 'react';
import { Modal, Platform, Pressable, StyleSheet, Text } from 'react-native';
import { useCopy } from '../settings/SettingsProvider';
import { black, colors, white } from '../theme';

interface MenuAction {
  label: string;
  onPress(): void;
  destructive?: boolean;
  checked?: boolean;
  /** Presents a native screen of its own (full screen video): on iOS it waits until this dialog is gone. */
  afterDismiss?: boolean;
}

export interface MenuSpec { title: string; message?: string; actions: MenuAction[] }

/** Small dialog with a list of actions and a Cancel row; the same on every platform (Alert.alert does nothing on web). */
export function ActionMenu({ menu, onClose }: { menu: MenuSpec | null; onClose(): void }) {
  const copy = useCopy();
  // An action that presents a native screen of its own is refused by iOS while this modal is still on screen, so it
  // runs once iOS reports the dismissal. Elsewhere there is no such conflict and it runs right after the close.
  const pending = useRef<(() => void) | null>(null);
  const choose = (a: MenuAction) => {
    onClose();
    if (a.afterDismiss && Platform.OS === 'ios') pending.current = a.onPress;
    else a.onPress();
  };
  const onDismiss = () => {
    const action = pending.current;
    pending.current = null;
    action?.();
  };
  return (
    <Modal visible={menu !== null} transparent animationType="fade" onRequestClose={onClose} onDismiss={onDismiss}>
      {/* Neither the backdrop nor the dialog is an element of its own: a screen reader would not reach the options. */}
      <Pressable style={styles.backdrop} onPress={onClose} accessible={false} onAccessibilityEscape={onClose}>
        {menu && (
          <Pressable style={styles.dialog} onPress={() => {}} accessible={false}>
            <Text style={styles.title} numberOfLines={2}>{menu.title}</Text>
            {menu.message !== undefined && <Text style={styles.message}>{menu.message}</Text>}
            {menu.actions.map((a) => (
              <Pressable
                key={a.label}
                style={styles.row}
                onPress={() => choose(a)}
                accessibilityRole="button"
                accessibilityLabel={a.label}
                accessibilityState={a.checked === undefined ? undefined : { checked: a.checked }}
              >
                <Text style={[styles.rowText, a.destructive && styles.destructive, a.checked && styles.checked]}>
                  {a.checked ? `✓ ${a.label}` : a.label}
                </Text>
              </Pressable>
            ))}
            <Pressable style={styles.row} onPress={onClose} accessibilityRole="button">
              <Text style={styles.rowText}>{copy.cancel}</Text>
            </Pressable>
          </Pressable>
        )}
      </Pressable>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: black(0.6), padding: 24 },
  dialog: { width: '100%', maxWidth: 360, gap: 4, padding: 16, borderRadius: 16, backgroundColor: colors.surface },
  title: { color: colors.white, fontSize: 18, fontWeight: '700' },
  message: { color: white(0.7), fontSize: 14, marginTop: 4 },
  row: { paddingVertical: 12 },
  rowText: { color: colors.white, fontSize: 16 },
  checked: { fontWeight: '700' },
  destructive: { color: colors.danger },
});
