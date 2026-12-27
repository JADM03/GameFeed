import { Ionicons } from '@expo/vector-icons';
import { SUPPORTED_REGIONS } from '@shared/regions';
import { useRouter } from 'expo-router';
import { useEffect } from 'react';
import { Linking, Pressable, ScrollView, StyleSheet, Switch, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { AccountSection } from '../src/components/AccountSection';
import { ScreenHeader } from '../src/components/ScreenHeader';
import { SettingsSelect } from '../src/components/SettingsSelect';
import { privacyUrl } from '../src/config';
import type { Language } from '../src/i18n/strings';
import { useGoBack } from '../src/navigation/useGoBack';
import { REGION_INFO } from '../src/settings/settings';
import { useCopy, useSettings } from '../src/settings/SettingsProvider';
import { useReports } from '../src/social/ReportsProvider';
import { colors, white } from '../src/theme';

export { ErrorBoundary } from '../src/components/ScreenError';

const LANGUAGES: Array<{ code: Language; label: string }> = [
  { code: 'en', label: 'English' },
  { code: 'es', label: 'Español' },
];

export default function SettingsScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const copy = useCopy();
  const { settings, setRegion, setLanguage, setRotateToFullscreen, setHideOffensive } = useSettings();
  const { moderator, checkModerator } = useReports();
  useEffect(checkModerator, [checkModerator]);
  const goBack = useGoBack();

  return (
    <View style={[styles.screen, { paddingTop: insets.top }]}>
      <ScreenHeader title={copy.settings} onBack={goBack} />
      <ScrollView contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + 24 }]} keyboardShouldPersistTaps="handled">
        <Text style={styles.section}>{copy.account}</Text>
        <AccountSection />

        <SettingsSelect
          label={copy.region}
          value={settings.region}
          options={SUPPORTED_REGIONS.map((code) => ({
            value: code,
            label: `${REGION_INFO[code].name[settings.language]} (${REGION_INFO[code].currency})`,
          }))}
          onChange={setRegion}
          testID="settings-region"
        />
        <Text style={styles.settingHint}>{copy.regionHint}</Text>

        <SettingsSelect
          label={copy.language}
          value={settings.language}
          options={LANGUAGES.map((l) => ({ value: l.code, label: l.label }))}
          onChange={setLanguage}
          testID="settings-language"
        />

        <View style={styles.switchRow}>
          <Text style={styles.switchLabel}>{copy.rotateSetting}</Text>
          <Switch
            value={settings.rotateToFullscreen}
            onValueChange={setRotateToFullscreen}
            accessibilityRole="switch"
            accessibilityLabel={copy.rotateSetting}
            testID="settings-rotate"
          />
        </View>
        <Text style={styles.settingHint}>{copy.rotateSettingHint}</Text>

        <Pressable
          style={styles.switchRow}
          onPress={() => router.push('/genres')}
          accessibilityRole="button"
          accessibilityLabel={copy.genresSetting}
          hitSlop={8}
        >
          <Text style={styles.switchLabel}>{copy.genresSetting}</Text>
          <Ionicons name="chevron-forward" size={20} color={white(0.6)} />
        </Pressable>
        <Text style={styles.settingHint}>{copy.genresSettingHint}</Text>

        <View style={styles.switchRow}>
          <Text style={styles.switchLabel}>{copy.offensiveSetting}</Text>
          <Switch
            value={settings.hideOffensive}
            onValueChange={setHideOffensive}
            accessibilityRole="switch"
            accessibilityLabel={copy.offensiveSetting}
            testID="settings-offensive"
          />
        </View>
        <Text style={styles.settingHint}>{copy.offensiveSettingHint}</Text>

        {moderator && (
          <Pressable
            style={styles.switchRow}
            onPress={() => router.push('/reports')}
            accessibilityRole="button"
            accessibilityLabel={copy.reportsTitle}
            hitSlop={8}
          >
            <Text style={styles.switchLabel}>{copy.reportsTitle}</Text>
            <Ionicons name="chevron-forward" size={20} color={white(0.6)} />
          </Pressable>
        )}

        <Text style={styles.section}>{copy.about}</Text>
        <Pressable
          style={styles.linkRow}
          onPress={() => { Linking.openURL(privacyUrl(settings.language)).catch(() => {}); }}
          accessibilityRole="link"
          accessibilityLabel={copy.privacyPolicy}
          hitSlop={8}
        >
          <Text style={styles.switchLabel}>{copy.privacyPolicy}</Text>
          <Ionicons name="open-outline" size={20} color={white(0.6)} />
        </Pressable>
        <Text style={styles.hint}>{copy.legalNotice}</Text>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.black },
  content: { paddingHorizontal: 16 },
  section: { color: colors.white, fontSize: 18, fontWeight: '700', marginTop: 24, marginBottom: 8 },
  hint: { color: white(0.6), fontSize: 14, marginBottom: 8 },
  switchRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 20 },
  linkRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 12 },
  switchLabel: { color: colors.white, fontSize: 16, flex: 1, marginRight: 12 },
  settingHint: { color: white(0.6), fontSize: 14, marginTop: 6 },
});
