import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { TextPrompt } from '../../src/components/TextPrompt';
import { useSaved } from '../../src/saved/SavedProvider';
import { useFolderMenu } from '../../src/saved/useFolderMenu';
import { gamesIn, INTERESTED, liveFolders } from '../../src/saved/saved';
import { useCopy } from '../../src/settings/SettingsProvider';

export { ErrorBoundary } from '../../src/components/ScreenError';

export default function SavedIndex() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const copy = useCopy();
  const { state, createFolder } = useSaved();
  const [creating, setCreating] = useState(false);
  const { open: openFolderMenu, element: folderMenuElement } = useFolderMenu();
  const goBack = () => (router.canGoBack() ? router.back() : router.replace('/'));

  const rows = [
    { id: 'all', label: copy.allSaved },
    ...liveFolders(state).map((f) => ({ id: f.id, label: f.id === INTERESTED || f.system ? copy.interestedFolder : f.name })),
  ];

  return (
    <View style={[styles.screen, { paddingTop: insets.top }]}>
      <View style={styles.header}>
        <Pressable style={styles.iconButton} onPress={goBack} accessibilityRole="button" accessibilityLabel={copy.back} hitSlop={8}>
          <Ionicons name="chevron-back" size={24} color="#fff" />
        </Pressable>
        <Text style={styles.title}>{copy.savedTitle}</Text>
      </View>
      <ScrollView contentContainerStyle={[styles.list, { paddingBottom: insets.bottom + 16 }]}>
        {rows.map((r) => {
          const label = `${r.label} (${gamesIn(state, r.id).length})`;
          return (
            <Pressable key={r.id} style={styles.row} onPress={() => router.push(`/saved/${r.id}`)} onLongPress={() => openFolderMenu(r.id)} accessibilityRole="button" accessibilityLabel={label}>
              <Text style={styles.rowText}>{label}</Text>
              <Ionicons name="chevron-forward" size={20} color="rgba(255,255,255,0.6)" />
            </Pressable>
          );
        })}
        <Pressable style={styles.row} onPress={() => setCreating(true)} accessibilityRole="button">
          <Text style={styles.newText}>{`+ ${copy.newFolder}`}</Text>
        </Pressable>
      </ScrollView>
      {folderMenuElement}
      <TextPrompt
        visible={creating}
        title={copy.newFolder}
        onSubmit={(name) => { if (createFolder(name) !== null) setCreating(false); }}
        onCancel={() => setCreating(false)}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: '#000' },
  header: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 12, paddingVertical: 8 },
  title: { color: '#fff', fontSize: 22, fontWeight: '700' },
  iconButton: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.1)' },
  list: { paddingHorizontal: 12, gap: 10 },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', padding: 16, borderRadius: 12, backgroundColor: 'rgba(255,255,255,0.06)' },
  rowText: { color: '#fff', fontSize: 16, fontWeight: '600' },
  newText: { color: '#a4d007', fontSize: 16, fontWeight: '600' },
});
