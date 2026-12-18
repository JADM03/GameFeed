import { Ionicons } from '@expo/vector-icons';
import type { CatalogGame } from '@shared/catalog';
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useSaved } from '../saved/SavedProvider';
import { INTERESTED, liveFolders, MAX_FOLDER_NAME, MAX_GAME_FOLDERS } from '../saved/saved';
import { useOverlayOpen } from '../feed/overlays';
import { useCopy } from '../settings/SettingsProvider';
import { useToast } from './Toast';

interface Props {
  game: CatalogGame | null;
  onClose(): void;
}

/** Bottom sheet to choose the folders of a game; the choice is applied with "Done". */
export function FolderSheet({ game, onClose }: Props) {
  const copy = useCopy();
  const insets = useSafeAreaInsets();
  const saved = useSaved();
  const [selection, setSelection] = useState<string[]>([]);
  const [creating, setCreating] = useState(false);
  const [draft, setDraft] = useState('');

  const appid = game?.appid ?? null;
  useOverlayOpen(game !== null);
  // Starts from the folders the game is in whenever the sheet opens for a game.
  useEffect(() => {
    if (appid === null) return;
    const live = new Set(liveFolders(saved.state).map((f) => f.id));
    const current = saved.state.games[String(appid)];
    setSelection(current && !current.deleted ? current.folders.filter((id) => live.has(id)) : []);
    setCreating(false);
    setDraft('');
    // Only when the target game changes; later changes to the saved state must not reset the user's choice.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [appid]);

  if (game === null) return <Modal visible={false} transparent animationType="slide" />;

  const toggle = (id: string) => setSelection((s) => (s.includes(id) ? s.filter((x) => x !== id) : s.length < MAX_GAME_FOLDERS ? [...s, id] : s));
  const submitNew = () => {
    const id = saved.createFolder(draft);
    if (id !== null) {
      setSelection((s) => (s.includes(id) || s.length >= MAX_GAME_FOLDERS ? s : [...s, id]));
      setDraft('');
      setCreating(false);
    }
  };
  // Every way of closing the sheet applies the choice; dismissing without ticking anything never saves the game.
  const apply = (dismiss: boolean) => {
    if (saved.isSaved(game.appid)) {
      // An unchanged selection writes nothing: it would bump updatedAt and could overwrite another device's change.
      const current = saved.state.games[String(game.appid)].folders;
      const same = current.length === selection.length && selection.every((id) => current.includes(id));
      if (!same) saved.setFolders(game.appid, selection);
    }
    else if (!dismiss || selection.length > 0) saved.save(game, selection);
    onClose();
  };
  const done = () => apply(false);
  const dismiss = () => apply(true);

  return (
    <Modal visible transparent animationType="slide" onRequestClose={dismiss}>
      <Pressable style={styles.backdrop} onPress={dismiss} accessibilityLabel={copy.close} />
      <View style={[styles.sheet, { paddingBottom: insets.bottom + 16 }]}>
        <Text style={styles.title} numberOfLines={1}>{game.name}</Text>
        <ScrollView style={styles.list} keyboardShouldPersistTaps="handled">
          {liveFolders(saved.state).map((f) => {
            const on = selection.includes(f.id);
            const label = f.id === INTERESTED || f.system ? copy.interestedFolder : f.name;
            return (
              <Pressable
                key={f.id}
                style={styles.row}
                onPress={() => toggle(f.id)}
                accessibilityRole="checkbox"
                accessibilityLabel={label}
                accessibilityState={{ checked: on }}
              >
                <Ionicons name={on ? 'checkbox' : 'square-outline'} size={24} color={on ? '#a4d007' : '#fff'} />
                <Text style={styles.rowText}>{label}</Text>
              </Pressable>
            );
          })}
          {creating ? (
            <TextInput
              style={styles.input}
              value={draft}
              onChangeText={setDraft}
              onSubmitEditing={submitNew}
              placeholder={copy.folderName}
              placeholderTextColor="rgba(255,255,255,0.5)"
              maxLength={MAX_FOLDER_NAME}
              autoFocus
              returnKeyType="done"
            />
          ) : (
            <Pressable style={styles.row} onPress={() => setCreating(true)} accessibilityRole="button">
              <Text style={styles.newText}>{`+ ${copy.newFolder}`}</Text>
            </Pressable>
          )}
        </ScrollView>
        <Pressable style={styles.done} onPress={done} accessibilityRole="button">
          <Text style={styles.doneText}>{copy.done}</Text>
        </Pressable>
      </View>
    </Modal>
  );
}

interface SaveActionApi { open(game: CatalogGame): void }
const SaveActionContext = createContext<SaveActionApi | null>(null);

/** Hosts the single folder sheet so any screen can open it. Goes inside the ToastProvider. */
export function SaveActionProvider({ children }: { children: ReactNode }) {
  const [target, setTarget] = useState<CatalogGame | null>(null);
  const open = useCallback((game: CatalogGame) => setTarget(game), []);
  const close = useCallback(() => setTarget(null), []);
  const api = useMemo(() => ({ open }), [open]);
  return (
    <SaveActionContext.Provider value={api}>
      {children}
      <FolderSheet game={target} onClose={close} />
    </SaveActionContext.Provider>
  );
}

/** Opens the folder sheet for a game without changing whether it is saved. */
export function useFolderSheet(): (game: CatalogGame) => void {
  const ctx = useContext(SaveActionContext);
  if (!ctx) throw new Error('useFolderSheet must be used inside <SaveActionProvider>');
  return ctx.open;
}

/** Saves or unsaves a game and shows the matching toast ("Choose folder" or "Undo"). */
export function useSaveAction(): (game: CatalogGame) => void {
  const ctx = useContext(SaveActionContext);
  if (!ctx) throw new Error('useSaveAction must be used inside <SaveActionProvider>');
  const saved = useSaved();
  const toast = useToast();
  const copy = useCopy();
  const { toggle } = saved;
  return useCallback((game: CatalogGame) => {
    const r = toggle(game);
    if (r.saved) toast.show(copy.savedToast, { label: copy.chooseFolder, onPress: () => ctx.open(game) });
    else toast.show(copy.removedFromSaved, { label: copy.undo, onPress: r.undo });
  }, [toggle, toast, copy, ctx]);
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.5)' },
  sheet: { backgroundColor: '#1a1a1a', borderTopLeftRadius: 16, borderTopRightRadius: 16, padding: 16, gap: 12, maxHeight: '70%' },
  title: { color: '#fff', fontSize: 18, fontWeight: '700' },
  list: { flexGrow: 0 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12 },
  rowText: { color: '#fff', fontSize: 16 },
  newText: { color: '#a4d007', fontSize: 16, fontWeight: '600' },
  input: { color: '#fff', fontSize: 16, paddingVertical: 10, paddingHorizontal: 12, borderRadius: 8, backgroundColor: 'rgba(255,255,255,0.12)' },
  done: { alignItems: 'center', paddingVertical: 14, borderRadius: 12, backgroundColor: '#a4d007' },
  doneText: { color: '#000', fontSize: 17, fontWeight: '700' },
});
