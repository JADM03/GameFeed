import { useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { PendingChangesError, useAuth } from '../auth/AuthProvider';
import { AuthError, type AuthErrorCode } from '../auth/authService';
import { useCopy } from '../settings/SettingsProvider';
import { useIdentity } from '../social/IdentityProvider';
import { UsernameTakenError, type UsernameProblem } from '../social/username';
import { useUsernameCheck } from '../social/useUsernameCheck';
import { colors, white } from '../theme';
import { ActionMenu } from './ActionMenu';
import { Avatar } from './Avatar';
import { useDeleteAccount } from './DeleteAccount';
import { UsernamePrompt } from './UsernamePrompt';

/** Settings → Account: the form to register or sign in, or the signed-in account with its name, email and sign-out. */
export function AccountSection() {
  const copy = useCopy();
  const auth = useAuth();
  const identity = useIdentity();
  const deleteAccount = useDeleteAccount();
  const [email, setEmail] = useState('');
  const [username, setUsername] = useState('');
  const [nameProblem, setNameProblem] = useState<UsernameProblem | 'taken' | null>(null);
  const [renaming, setRenaming] = useState(false);
  const check = useUsernameCheck(username, identity.isAvailable);
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<AuthErrorCode | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [verifyNote, setVerifyNote] = useState<{ text: string; ok: boolean } | null>(null);

  const [signingOut, setSigningOut] = useState(false);
  const [unsaved, setUnsaved] = useState(false);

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

  const signOut = (force = false) => run(async () => {
    setSigningOut(true);
    try {
      await auth.signOut({ force });
    } catch (e) {
      if (!(e instanceof PendingChangesError)) throw e;
      setUnsaved(true);
    } finally {
      setSigningOut(false);
    }
  });

  if (auth.status === 'starting') {
    return <ActivityIndicator color={colors.white} accessibilityLabel={copy.accountStarting} />;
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
            {name !== null && <Avatar name={name} />}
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
        {!user.emailVerified && (
          <View style={styles.block}>
            <Text style={styles.hint}>{copy.verifyEmailPrompt(mail)}</Text>
            {identity.pendingUsername !== null && <Text style={styles.hint}>{copy.usernameHeld(identity.pendingUsername)}</Text>}
            {verifyNote && <Text style={verifyNote.ok ? styles.notice : styles.error}>{verifyNote.text}</Text>}
            <Pressable
              style={styles.secondary}
              disabled={busy}
              onPress={() => run(async () => {
                try {
                  await auth.sendVerification();
                  setVerifyNote({ text: copy.emailSent, ok: true });
                } catch (e) {
                  if (e instanceof AuthError && e.code === 'too-many-requests') setVerifyNote({ text: copy.waitBeforeResend, ok: false });
                  else throw e;
                }
              })}
              accessibilityRole="button"
            >
              <Text style={styles.secondaryText}>{copy.resendEmail}</Text>
            </Pressable>
            <Pressable
              style={styles.secondary}
              disabled={busy}
              onPress={() => run(async () => {
                await auth.reloadUser();
                setVerifyNote({ text: copy.notVerifiedYet, ok: false });
              })}
              accessibilityRole="button"
            >
              <Text style={styles.secondaryText}>{copy.iVerified}</Text>
            </Pressable>
          </View>
        )}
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
        <Pressable style={styles.secondary} disabled={busy} onPress={() => { void signOut(); }} accessibilityRole="button">
          <Text style={styles.secondaryText}>{signingOut ? copy.savingChanges : copy.signOut}</Text>
        </Pressable>
        <Pressable style={styles.delete} disabled={busy} onPress={deleteAccount} accessibilityRole="button">
          <Text style={styles.deleteText}>{copy.deleteAccount}</Text>
        </Pressable>
        <ActionMenu
          menu={unsaved ? {
            title: copy.unsavedChanges,
            message: copy.unsavedChangesHint,
            actions: [
              { label: copy.retry, onPress: () => { void signOut(); } },
              { label: copy.signOutAnyway, destructive: true, onPress: () => { void signOut(true); } },
            ],
          } : null}
          onClose={() => setUnsaved(false)}
        />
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
  const shownProblem = check.problem ?? (check.taken ? 'taken' : nameProblem);

  return (
    <View style={styles.block}>
      <Text style={styles.hint}>{copy.accountHint}</Text>
      <TextInput
        style={styles.input}
        value={email}
        onChangeText={setEmail}
        placeholder={copy.email}
        placeholderTextColor={white(0.4)}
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
        placeholderTextColor={white(0.4)}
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
        placeholderTextColor={white(0.4)}
        autoCapitalize="none"
        autoCorrect={false}
        textContentType="username"
      />
      {shownProblem && <Text style={styles.error}>{copy.usernameErrors[shownProblem]}</Text>}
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

const styles = StyleSheet.create({
  hint: { color: white(0.6), fontSize: 14, marginBottom: 8 },
  block: { gap: 10 },
  input: { color: colors.white, backgroundColor: white(0.08), borderRadius: 10, paddingHorizontal: 12, paddingVertical: 12, fontSize: 16 },
  profile: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  profileText: { gap: 2 },
  username: { color: colors.white, fontSize: 18, fontWeight: '700' },
  link: { color: colors.accent, fontSize: 15, fontWeight: '600' },
  email: { color: colors.white, fontSize: 16, fontWeight: '600' },
  error: { color: colors.error, fontSize: 14 },
  notice: { color: colors.success, fontSize: 14 },
  primary: { backgroundColor: colors.white, borderRadius: 10, paddingVertical: 12, alignItems: 'center' },
  primaryText: { color: colors.black, fontSize: 16, fontWeight: '700' },
  secondary: { borderWidth: 1, borderColor: white(0.4), borderRadius: 10, paddingVertical: 12, alignItems: 'center' },
  secondaryText: { color: colors.white, fontSize: 16, fontWeight: '600' },
  delete: { paddingVertical: 12, alignItems: 'center' },
  deleteText: { color: colors.error, fontSize: 16, fontWeight: '600' },
  disabled: { opacity: 0.5 },
});
