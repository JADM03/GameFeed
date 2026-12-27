import { useIsFocused, useLocalSearchParams } from 'expo-router';
import { StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { BackButton } from '../../src/components/HeaderButton';
import { useGoBack } from '../../src/navigation/useGoBack';
import { GameDetailsView } from '../../src/components/GameDetailsView';
import { colors } from '../../src/theme';

export { ErrorBoundary } from '../../src/components/ScreenError';

export default function GameDetails() {
  const { appid } = useLocalSearchParams<{ appid: string }>();
  const insets = useSafeAreaInsets();
  const focused = useIsFocused();
  const goBack = useGoBack();

  return (
    <View style={styles.screen}>
      <GameDetailsView appid={Number(appid)} active focused={focused} />
      <BackButton onMedia onPress={goBack} style={[styles.back, { top: insets.top + 8 }]} />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.black },
  back: { position: 'absolute', left: 12 },
});
