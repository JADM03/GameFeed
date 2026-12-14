import { Ionicons } from '@expo/vector-icons';
import { SUPPORTED_REGIONS } from '@shared/regions';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAuth } from '../src/auth/AuthProvider';
import { AuthError, type AuthErrorCode } from '../src/auth/authService';
import type { Language } from '../src/i18n/strings';
import { UsernamePrompt } from '../src/components/UsernamePrompt';
import { REGION_INFO } from '../src/settings/settings';
import { useCopy, useSettings } from '../src/settings/SettingsProvider';
import { useIdentity } from '../src/social/IdentityProvider';
import { UsernameTakenError, type UsernameProblem } from '../src/social/username';
import { useUsernameCheck } from '../src/social/useUsernameCheck';

const LANGUAGES: Array<{ code: Language; label: string }> = [
  { code: 'en', label: 'English' },
  { code: 'es', label: 'Español' },
];

function Option({ label, selected, onPress }: { label: string; selected: boolean; onPress: () => void }) {
  return (
    <Pressable
      style={[styles.option, selected && styles.optionSelected]}
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ selected }}
    >
      <Text style={styles.optionText}>{label}</Text>
      {selected && <Ionicons name="checkmark" size={20} color="#4ade80" />}
    </Pressable>
  );
}

function AccountSection() {
  const copy = useCopy();
  const auth = useAuth();
  const identity = useIdentity();
  const [email, setEmail] = useState('');
  const [username, setUsername] = useState('');
  const [nameProblem, setNameProblem] = useState<UsernameProblem | 'taken' | null>(null);
  const [renaming, setRenaming] = useState(false);
  const check = useUsernameCheck(username, identity.isAvailable);
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<AuthErrorCode | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const run = async (action: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await action();
      setPassword('');
    } catch (e) {
      if (e instanceof UsernameTakenError) setNameProblem('taken');
      else setError(e instanceof AuthError ? e.code : 'unknown');
    } finally {
      setBusy(false);
    }
  };

  if (auth.status === 'starting') {
    return <ActivityIndicator color="#fff" accessibilityLabel={copy.accountStarting} />;
  }
  if (auth.status === 'offline') {
    return (
      <View style={styles.block}>
        <Text style={styles.hint}>{copy.accountUnavailable}</Text>
        <Pressable style={styles.secondary} onPress={auth.retry} accessibilityRole="button">
          <Text style={styles.secondaryText}>{copy.retry}</Text>
        </Pressable>
      </View>
    );
  }

  const { user } = auth;
  if (!user.anonymous) {
    const mail = user.email ?? '';
    const name = identity.username;
    return (
      <View style={styles.block}>
        {identity.status === 'ready' && (
          <View style={styles.profile}>
            {name !== null && (
              <View style={styles.avatar} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
                <Text style={styles.avatarText}>{name.charAt(0).toUpperCase()}</Text>
              </View>
            )}
            <View style={styles.profileText}>
              {name !== null && <Text style={styles.username}>{`@${name}`}</Text>}
              <Pressable onPress={() => setRenaming(true)} accessibilityRole="button" hitSlop={8}>
                <Text style={styles.link}>{name !== null ? copy.changeName : copy.chooseUsername}</Text>
              </Pressable>
            </View>
          </View>
        )}
        <UsernamePrompt
          visible={renaming}
          title={name !== null ? copy.changeName : copy.chooseUsername}
          current={name}
          isAvailable={identity.isAvailable}
          onSubmit={async (next) => { await identity.rename(next); setRenaming(false); }}
          onCancel={() => setRenaming(false)}
        />
        <Text style={styles.hint}>{copy.signedInAs}</Text>
        <Text style={styles.email}>{mail}</Text>
        {notice && <Text style={styles.notice}>{notice}</Text>}
        {error && <Text style={styles.error}>{copy.authErrors[error]}</Text>}
        <Pressable
          style={styles.secondary}
          disabled={busy}
          onPress={() => run(async () => { await auth.resetPassword(mail); setNotice(copy.resetSent(mail)); })}
          accessibilityRole="button"
        >
          <Text style={styles.secondaryText}>{copy.resetPassword}</Text>
        </Pressable>
        <Pressable style={styles.secondary} disabled={busy} onPress={() => run(() => auth.signOut())} accessibilityRole="button">
          <Text style={styles.secondaryText}>{copy.signOut}</Text>
        </Pressable>
      </View>
    );
  }

  const register = () => {
    if (check.name === '' || check.problem !== null) {
      setNameProblem(check.problem ?? 'length');
      setNotice(null);
      return;
    }
    if (password.length < 6) {
      setError('weak-password');
      setNotice(null);
      return;
    }
    setNameProblem(null);
    void run(() => identity.register(email.trim(), password, username));
  };

  return (
    <View style={styles.block}>
      <Text style={styles.hint}>{copy.accountHint}</Text>
      <TextInput
        style={styles.input}
        value={email}
        onChangeText={setEmail}
        placeholder={copy.email}
        placeholderTextColor="rgba(255,255,255,0.4)"
        autoCapitalize="none"
        autoCorrect={false}
        keyboardType="email-address"
        textContentType="emailAddress"
      />
      <TextInput
        style={styles.input}
        value={password}
        onChangeText={setPassword}
        placeholder={copy.password}
        placeholderTextColor="rgba(255,255,255,0.4)"
        secureTextEntry
        autoCapitalize="none"
        autoCorrect={false}
        textContentType="password"
      />
      <TextInput
        style={styles.input}
        value={username}
        onChangeText={(t) => { setUsername(t); setNameProblem(null); }}
        placeholder={copy.usernamePlaceholder}
        placeholderTextColor="rgba(255,255,255,0.4)"
        autoCapitalize="none"
        autoCorrect={false}
        textContentType="username"
      />
      {(() => {
        const shown = check.problem ?? (check.taken ? 'taken' : nameProblem);
        return shown && <Text style={styles.error}>{copy.usernameErrors[shown]}</Text>;
      })()}
      {error && <Text style={styles.error}>{copy.authErrors[error]}</Text>}
      <Pressable style={[styles.primary, busy && styles.disabled]} disabled={busy} onPress={register} accessibilityRole="button">
        <Text style={styles.primaryText}>{copy.createAccount}</Text>
      </Pressable>
      <Pressable
        style={[error === 'email-in-use' ? styles.primary : styles.secondary, busy && styles.disabled]}
        disabled={busy}
        onPress={() => run(() => auth.signIn(email.trim(), password))}
        accessibilityRole="button"
      >
        <Text style={error === 'email-in-use' ? styles.primaryText : styles.secondaryText}>{copy.signIn}</Text>
      </Pressable>
    </View>
  );
}

export default function SettingsScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const copy = useCopy();
  const { settings, setRegion, setLanguage } = useSettings();
  const goBack = () => (router.canGoBack() ? router.back() : router.replace('/'));

  return (
    <View style={[styles.screen, { paddingTop: insets.top }]}>
      <View style={styles.header}>
        <Pressable style={styles.iconButton} onPress={goBack} accessibilityRole="button" accessibilityLabel={copy.back} hitSlop={8}>
          <Ionicons name="chevron-back" size={24} color="#fff" />
        </Pressable>
        <Text style={styles.title}>{copy.settings}</Text>
      </View>
      <ScrollView contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + 24 }]} keyboardShouldPersistTaps="handled">
        <Text style={styles.section}>{copy.region}</Text>
        <Text style={styles.hint}>{copy.regionHint}</Text>
        {SUPPORTED_REGIONS.map((code) => {
          const info = REGION_INFO[code];
          return (
            <Option
              key={code}
              label={`${info.name[settings.language]} (${info.currency})`}
              selected={settings.region === code}
              onPress={() => setRegion(code)}
            />
          );
        })}

        <Text style={styles.section}>{copy.language}</Text>
        {LANGUAGES.map((l) => (
          <Option key={l.code} label={l.label} selected={settings.language === l.code} onPress={() => setLanguage(l.code)} />
        ))}

        <Text style={styles.section}>{copy.account}</Text>
        <AccountSection />
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: '#000' },
  header: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 12, paddingVertical: 8 },
  iconButton: { padding: 6 },
  title: { color: '#fff', fontSize: 20, fontWeight: '700', marginLeft: 8 },
  content: { paddingHorizontal: 16 },
  section: { color: '#fff', fontSize: 18, fontWeight: '700', marginTop: 24, marginBottom: 8 },
  hint: { color: 'rgba(255,255,255,0.6)', fontSize: 14, marginBottom: 8 },
  option: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    paddingVertical: 12, paddingHorizontal: 12, borderRadius: 10, marginBottom: 6, backgroundColor: 'rgba(255,255,255,0.08)',
  },
  optionSelected: { backgroundColor: 'rgba(74,222,128,0.18)' },
  optionText: { color: '#fff', fontSize: 16 },
  block: { gap: 10 },
  input: { color: '#fff', backgroundColor: 'rgba(255,255,255,0.08)', borderRadius: 10, paddingHorizontal: 12, paddingVertical: 12, fontSize: 16 },
  profile: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  avatar: { width: 48, height: 48, borderRadius: 24, alignItems: 'center', justifyContent: 'center', backgroundColor: '#a4d007' },
  avatarText: { color: '#000', fontSize: 22, fontWeight: '700' },
  profileText: { gap: 2 },
  username: { color: '#fff', fontSize: 18, fontWeight: '700' },
  link: { color: '#a4d007', fontSize: 15, fontWeight: '600' },
  email: { color: '#fff', fontSize: 16, fontWeight: '600' },
  error: { color: '#f87171', fontSize: 14 },
  notice: { color: '#4ade80', fontSize: 14 },
  primary: { backgroundColor: '#fff', borderRadius: 10, paddingVertical: 12, alignItems: 'center' },
  primaryText: { color: '#000', fontSize: 16, fontWeight: '700' },
  secondary: { borderWidth: 1, borderColor: 'rgba(255,255,255,0.4)', borderRadius: 10, paddingVertical: 12, alignItems: 'center' },
  secondaryText: { color: '#fff', fontSize: 16, fontWeight: '600' },
  disabled: { opacity: 0.5 },
});
