import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ScreenHeader } from '../../src/components/ScreenHeader';
import { TextPrompt } from '../../src/components/TextPrompt';
import { useGoBack } from '../../src/navigation/useGoBack';
import { gamesIn, INTERESTED, liveFolders } from '../../src/saved/saved';
import { useSaved } from '../../src/saved/SavedProvider';
import { useFolderMenu } from '../../src/saved/useFolderMenu';
import { useCopy } from '../../src/settings/SettingsProvider';
import { colors, white } from '../../src/theme';

export { ErrorBoundary } from '../../src/components/ScreenError';

export default function SavedIndex() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const copy = useCopy();
  const { state, createFolder } = useSaved();
  const [creating, setCreating] = useState(false);
  const { open: openFolderMenu, element: folderMenuElement } = useFolderMenu();
  const goBack = useGoBack();

  const rows = [
    { id: 'all', label: copy.allSaved },
    ...liveFolders(state).map((f) => ({ id: f.id, label: f.id === INTERESTED || f.system ? copy.interestedFolder : f.name })),
  ];

  return (
    <View style={[styles.screen, { paddingTop: insets.top }]}>
      <ScreenHeader title={copy.savedTitle} onBack={goBack} />
      <ScrollView contentContainerStyle={[styles.list, { paddingBottom: insets.bottom + 16 }]}>
        {rows.map((r) => {
          const label = `${r.label} (${gamesIn(state, r.id).length})`;
          return (
            <Pressable
              key={r.id}
              style={styles.row}
              onPress={() => router.push(`/saved/${r.id}`)}
              onLongPress={() => openFolderMenu(r.id)}
              accessibilityRole="button"
              accessibilityLabel={label}
            >
              <Text style={styles.rowText}>{label}</Text>
              <Ionicons name="chevron-forward" size={20} color={white(0.6)} />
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
  screen: { flex: 1, backgroundColor: colors.black },
  list: { paddingHorizontal: 12, gap: 10 },
  row: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', padding: 16, borderRadius: 12,
    backgroundColor: white(0.06),
  },
  rowText: { color: colors.white, fontSize: 16, fontWeight: '600' },
  newText: { color: colors.accent, fontSize: 16, fontWeight: '600' },
});
