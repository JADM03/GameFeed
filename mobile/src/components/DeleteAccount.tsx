import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import { ActivityIndicator, Modal, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { useAuth } from '../auth/AuthProvider';
import { AuthError } from '../auth/authService';
import { useOverlayOpen } from '../feed/overlays';
import { useCopy } from '../settings/SettingsProvider';
import { black, colors, white } from '../theme';
import { useToast } from './Toast';

const DeleteAccountContext = createContext<(() => void) | null>(null);

/**
 * The dialog that deletes the account: warning, password and progress. It opens when somebody asks for it, and by itself
 * when the app starts with a deletion that stopped halfway.
 */
export function DeleteAccountProvider({ children }: { children: ReactNode }) {
  const copy = useCopy();
  const { show } = useToast();
  const { deletion, deleteAccount } = useAuth();
  const [open, setOpen] = useState(false);
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  // From the moment the button is pressed until it ends, checking the password included.
  const [busy, setBusy] = useState(false);
  const [percent, setPercent] = useState(0);
  useOverlayOpen(open);

  const ask = useCallback(() => { setPassword(''); setError(null); setPercent(0); setOpen(true); }, []);
  useEffect(() => { if (deletion === 'unfinished') setOpen(true); }, [deletion]);

  const run = async () => {
    if (busy || password === '') return;
    setBusy(true);
    setError(null);
    try {
      await deleteAccount(password, (done, total) => setPercent(Math.round((done / total) * 100)));
      setOpen(false);
      setPassword('');
      show(copy.deleteAccountDone);
    } catch (e) {
      if (e instanceof AuthError && e.code === 'wrong-credentials') setError(copy.wrongPassword);
      else if (e instanceof AuthError && e.code === 'too-many-requests') setError(copy.authErrors[e.code]);
      else setError(copy.deleteAccountFailed);
    } finally {
      setBusy(false);
    }
  };
  const close = () => { if (!busy) setOpen(false); };
  const off = busy || password === '';

  return (
    <DeleteAccountContext.Provider value={ask}>
      {children}
      <Modal visible={open} transparent animationType="fade" onRequestClose={close}>
        <View style={styles.backdrop}>
          <View style={styles.dialog}>
            <Text style={styles.title}>{copy.deleteAccountTitle}</Text>
            <Text style={styles.text}>{deletion === 'none' ? copy.deleteAccountWarning : copy.deleteAccountUnfinished}</Text>
            {busy ? (
              <View style={styles.progress} accessibilityLiveRegion="polite">
                <ActivityIndicator color={colors.white} />
                <Text style={styles.text}>{copy.deleteAccountProgress(percent)}</Text>
              </View>
            ) : (
              <TextInput
                style={styles.input}
                value={password}
                onChangeText={(t) => { setPassword(t); setError(null); }}
                onSubmitEditing={() => { void run(); }}
                placeholder={copy.yourPassword}
                placeholderTextColor={white(0.5)}
                secureTextEntry
                autoCapitalize="none"
                autoCorrect={false}
                textContentType="password"
              />
            )}
            {error !== null && <Text style={styles.error}>{error}</Text>}
            <Pressable
              style={[styles.button, styles.destructive, off && styles.off]}
              disabled={off}
              onPress={() => { void run(); }}
              accessibilityRole="button"
              accessibilityState={{ disabled: off }}
            >
              <Text style={styles.destructiveText}>{copy.deleteAccountConfirm}</Text>
            </Pressable>
            <Pressable style={[styles.button, busy && styles.off]} disabled={busy} onPress={close} accessibilityRole="button">
              <Text style={styles.cancelText}>{copy.cancel}</Text>
            </Pressable>
          </View>
        </View>
      </Modal>
    </DeleteAccountContext.Provider>
  );
}

/** Opens the dialog. */
export function useDeleteAccount(): () => void {
  const ask = useContext(DeleteAccountContext);
  if (!ask) throw new Error('useDeleteAccount must be used inside DeleteAccountProvider');
  return ask;
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: black(0.6), padding: 24 },
  dialog: { width: '100%', maxWidth: 360, gap: 12, padding: 16, borderRadius: 16, backgroundColor: colors.surface },
  title: { color: colors.white, fontSize: 18, fontWeight: '700' },
  text: { color: white(0.8), fontSize: 15, lineHeight: 21 },
  input: { color: colors.white, fontSize: 16, paddingVertical: 12, paddingHorizontal: 12, borderRadius: 8, backgroundColor: white(0.12) },
  progress: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 10 },
  error: { color: colors.error, fontSize: 14 },
  button: { paddingVertical: 12, borderRadius: 10, alignItems: 'center' },
  destructive: { backgroundColor: colors.error },
  destructiveText: { color: colors.black, fontSize: 16, fontWeight: '700' },
  cancelText: { color: colors.white, fontSize: 16 },
  off: { opacity: 0.5 },
});
