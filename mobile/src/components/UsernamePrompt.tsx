import { useEffect, useState } from 'react';
import { Modal, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { useOverlayOpen } from '../feed/overlays';
import { useCopy } from '../settings/SettingsProvider';
import { MAX_USERNAME, UsernameTakenError } from '../social/username';
import { useUsernameCheck } from '../social/useUsernameCheck';
import { black, colors, white } from '../theme';

interface Props {
  visible: boolean;
  title: string;
  /** The name the account has now (renaming); it is not checked and submitting it just closes. */
  current?: string | null;
  isAvailable(name: string): Promise<boolean>;
  /** Saves the chosen (normalized) name; rejects with UsernameTakenError when someone else has it. */
  onSubmit(name: string): Promise<void>;
  onCancel(): void;
}

/** Centered dialog with one field; validates while typing and checks availability 400 ms after the last key. */
export function UsernamePrompt({ visible, title, current = null, isAvailable, onSubmit, onCancel }: Props) {
  const copy = useCopy();
  useOverlayOpen(visible);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [lost, setLost] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const { name, problem, taken } = useUsernameCheck(text, isAvailable, current);
  useEffect(() => { if (visible) { setText(current ?? ''); setLost(null); setFailed(false); } }, [visible, current]);

  const message = problem ? copy.usernameErrors[problem]
    : taken || lost === name ? copy.usernameErrors.taken
    : failed ? copy.authErrors.unknown : null;
  const blocked = busy || name === '' || problem !== null || taken || lost === name;

  const submit = async () => {
    if (blocked) return;
    setBusy(true);
    setFailed(false);
    try {
      await onSubmit(name);
    } catch (e) {
      if (e instanceof UsernameTakenError) setLost(name);
      else setFailed(true);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onCancel}>
      <View style={styles.backdrop}>
        <View style={styles.dialog}>
          <Text style={styles.title}>{title}</Text>
          <TextInput
            style={styles.input}
            value={text}
            onChangeText={(t) => { setText(t); setFailed(false); }}
            onSubmitEditing={() => void submit()}
            placeholder={copy.usernamePlaceholder}
            placeholderTextColor={white(0.5)}
            maxLength={MAX_USERNAME + 10}
            autoCapitalize="none"
            autoCorrect={false}
            autoFocus
            returnKeyType="done"
          />
          {message && <Text style={styles.error}>{message}</Text>}
          <View style={styles.buttons}>
            <Pressable style={styles.button} onPress={onCancel} accessibilityRole="button">
              <Text style={styles.cancelText}>{copy.cancel}</Text>
            </Pressable>
            <Pressable
              style={[styles.button, styles.primary, blocked && styles.disabled]}
              disabled={blocked}
              onPress={() => void submit()}
              accessibilityRole="button"
            >
              <Text style={styles.doneText}>{copy.done}</Text>
            </Pressable>
          </View>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: black(0.6), padding: 24 },
  dialog: { width: '100%', maxWidth: 360, gap: 12, padding: 16, borderRadius: 16, backgroundColor: colors.surface },
  title: { color: colors.white, fontSize: 18, fontWeight: '700' },
  input: { color: colors.white, fontSize: 16, paddingVertical: 10, paddingHorizontal: 12, borderRadius: 8, backgroundColor: white(0.12) },
  error: { color: colors.error, fontSize: 14 },
  buttons: { flexDirection: 'row', justifyContent: 'flex-end', gap: 8 },
  button: { paddingVertical: 10, paddingHorizontal: 16, borderRadius: 10 },
  primary: { backgroundColor: colors.accent },
  disabled: { opacity: 0.5 },
  cancelText: { color: colors.white, fontSize: 16 },
  doneText: { color: colors.black, fontSize: 16, fontWeight: '700' },
});
