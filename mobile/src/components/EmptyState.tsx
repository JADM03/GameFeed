import { StyleSheet, Text, View } from 'react-native';
import { colors } from '../theme';

export function EmptyState({ message }: { message: string }) {
  return (
    <View style={styles.container}>
      <Text style={styles.text}>{message}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24, backgroundColor: colors.black },
  text: { color: colors.white, fontSize: 16, textAlign: 'center' },
});
