import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Keyboard, Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useNetwork } from '../net/NetworkProvider';
import { colors } from '../theme';

const TOAST_MS = 4000;

interface ToastAction { label: string; onPress(): void }

interface ToastApi { show(message: string, action?: ToastAction): void }

interface Shown { id: number; message: string; action?: ToastAction }

const ToastContext = createContext<ToastApi | null>(null);

/**
 * One toast at a time: a new one replaces the current one; each lasts TOAST_MS.
 * It is drawn after the children and above them (the comments sheet included), and rises over the keyboard when it is up.
 */
export function ToastProvider({ children }: { children: ReactNode }) {
  const insets = useSafeAreaInsets();
  const { offline } = useNetwork();
  const [toast, setToast] = useState<Shown | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const seq = useRef(0);
  const [keyboard, setKeyboard] = useState(0);

  useEffect(() => {
    const ios = Platform.OS === 'ios';
    const up = Keyboard.addListener(ios ? 'keyboardWillShow' : 'keyboardDidShow', (e) => setKeyboard(e.endCoordinates.height));
    const down = Keyboard.addListener(ios ? 'keyboardWillHide' : 'keyboardDidHide', () => setKeyboard(0));
    return () => { up.remove(); down.remove(); };
  }, []);

  const clear = useCallback(() => {
    if (timer.current !== null) { clearTimeout(timer.current); timer.current = null; }
  }, []);
  const hide = useCallback(() => { clear(); setToast(null); }, [clear]);
  const show = useCallback((message: string, action?: ToastAction) => {
    clear();
    seq.current += 1;
    setToast({ id: seq.current, message, action });
    timer.current = setTimeout(() => { timer.current = null; setToast(null); }, TOAST_MS);
  }, [clear]);
  useEffect(() => clear, [clear]);

  const api = useMemo<ToastApi>(() => ({ show }), [show]);
  return (
    <ToastContext.Provider value={api}>
      {children}
      {toast && !offline && (
        <View testID="toast-wrap" style={[styles.wrap, { bottom: (keyboard > 0 ? keyboard : insets.bottom) + 16 }]}>
          <View key={toast.id} style={styles.toast} accessibilityLiveRegion="polite">
            <Text style={styles.message}>{toast.message}</Text>
            {toast.action && (
              <Pressable
                onPress={() => { const a = toast.action!; hide(); a.onPress(); }}
                accessibilityRole="button"
                hitSlop={8}
              >
                <Text style={styles.action}>{toast.action.label}</Text>
              </Pressable>
            )}
          </View>
        </View>
      )}
    </ToastContext.Provider>
  );
}

export function useToast(): ToastApi {
  const ctx = useContext(ToastContext);
  if (!ctx) throw new Error('useToast must be used inside <ToastProvider>');
  return ctx;
}

const styles = StyleSheet.create({
  wrap: { pointerEvents: 'box-none', position: 'absolute', left: 16, right: 16, alignItems: 'center', zIndex: 1000, elevation: 1000 },
  toast: {
    flexDirection: 'row', alignItems: 'center', gap: 16, paddingHorizontal: 16, paddingVertical: 12, borderRadius: 12,
    backgroundColor: colors.thumbnail,
  },
  message: { color: colors.white, fontSize: 15 },
  action: { color: colors.accent, fontSize: 15, fontWeight: '700' },
});
