import { Ionicons } from '@expo/vector-icons';
import { useIsFocused, useLocalSearchParams, useRouter } from 'expo-router';
import { Pressable, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { GameDetailsView } from '../../src/components/GameDetailsView';
import { useCopy } from '../../src/settings/SettingsProvider';

export { ErrorBoundary } from '../../src/components/ScreenError';

export default function GameDetails() {
  const { appid } = useLocalSearchParams<{ appid: string }>();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const copy = useCopy();
  const focused = useIsFocused();
  const goBack = () => (router.canGoBack() ? router.back() : router.replace('/'));

  return (
    <View style={styles.screen}>
      <GameDetailsView appid={Number(appid)} active focused={focused} />
      <Pressable style={[styles.back, { top: insets.top + 8 }]} onPress={goBack} accessibilityRole="button" accessibilityLabel={copy.back} hitSlop={8}>
        <Ionicons name="chevron-back" size={24} color="#fff" />
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: '#000' },
  back: { position: 'absolute', left: 12, width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(0,0,0,0.5)' },
});
