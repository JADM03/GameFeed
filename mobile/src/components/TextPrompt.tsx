import { useEffect, useState } from 'react';
import { Modal, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { useOverlayOpen } from '../feed/overlays';
import { MAX_FOLDER_NAME } from '../saved/saved';
import { useCopy } from '../settings/SettingsProvider';
import { black, colors, white } from '../theme';

interface Props {
  visible: boolean;
  title: string;
  initial?: string;
  onSubmit(text: string): void;
  onCancel(): void;
}

/** Small centered dialog with one text field; used where Alert.prompt does not exist (Android, web). */
export function TextPrompt({ visible, title, initial = '', onSubmit, onCancel }: Props) {
  const copy = useCopy();
  useOverlayOpen(visible);
  const [text, setText] = useState(initial);
  useEffect(() => { if (visible) setText(initial); }, [visible, initial]);
  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onCancel}>
      <View style={styles.backdrop}>
        <View style={styles.dialog}>
          <Text style={styles.title}>{title}</Text>
          <TextInput
            style={styles.input}
            value={text}
            onChangeText={setText}
            onSubmitEditing={() => onSubmit(text)}
            placeholder={copy.folderName}
            placeholderTextColor={white(0.5)}
            maxLength={MAX_FOLDER_NAME}
            autoFocus
            returnKeyType="done"
          />
          <View style={styles.buttons}>
            <Pressable style={styles.button} onPress={onCancel} accessibilityRole="button">
              <Text style={styles.cancelText}>{copy.cancel}</Text>
            </Pressable>
            <Pressable style={[styles.button, styles.primary]} onPress={() => onSubmit(text)} accessibilityRole="button">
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
  buttons: { flexDirection: 'row', justifyContent: 'flex-end', gap: 8 },
  button: { paddingVertical: 10, paddingHorizontal: 16, borderRadius: 10 },
  primary: { backgroundColor: colors.accent },
  cancelText: { color: colors.white, fontSize: 16 },
  doneText: { color: colors.black, fontSize: 16, fontWeight: '700' },
});
