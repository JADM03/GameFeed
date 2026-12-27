import { act, fireEvent, screen, waitFor } from '@testing-library/react-native';
import { Linking } from 'react-native';
import SettingsScreen from '../app/settings';
import { AuthProvider, useBeforeSignOut } from '../src/auth/AuthProvider';
import { DeleteAccountProvider } from '../src/components/DeleteAccount';
import { ToastProvider } from '../src/components/Toast';
import { CatalogDataProvider } from '../src/data/CatalogDataProvider';
import { en, es } from '../src/i18n/strings';
import { useSettings } from '../src/settings/SettingsProvider';
import { IdentityProvider } from '../src/social/IdentityProvider';
import { ReportsContext, type ReportsApi } from '../src/social/ReportsProvider';
import { fakeAppState, fakeAuthService, fakeFetch, fakeIdentityRemote, fakeReports, game, memoryStore, pricesUs, renderWithSettings, type FakeAuthService, type FakeIdentityRemote } from './helpers';

const mockBack = jest.fn();
const mockPush = jest.fn();
jest.mock('expo-router', () => ({
  useRouter: () => ({ push: mockPush, back: mockBack, replace: jest.fn(), canGoBack: () => true }),
}));

let seenRegion = '';
function Probe() {
  seenRegion = useSettings().settings.region;
  return null;
}

function renderSettings(svc: FakeAuthService = fakeAuthService(), enabled = true, remote: FakeIdentityRemote = fakeIdentityRemote(), extra: React.ReactNode = null, reports: ReportsApi = fakeReports) {
  const fetchFn = fakeFetch({ '/catalog.json': { version: 1, generatedAt: '2026-12-10T00:00:00Z', games: [game()] }, '/prices/us.json': pricesUs });
  return renderWithSettings(
    <AuthProvider service={enabled ? svc : undefined} enabled={enabled}>
      <CatalogDataProvider region="us" deps={{ fetchFn, store: memoryStore() }}>
        <Probe />
        {extra}
        <IdentityProvider remote={remote}>
          <ReportsContext.Provider value={reports}>
            <ToastProvider><DeleteAccountProvider><SettingsScreen /></DeleteAccountProvider></ToastProvider>
          </ReportsContext.Provider>
        </IdentityProvider>
      </CatalogDataProvider>
    </AuthProvider>,
  );
}

beforeEach(() => { mockBack.mockClear(); seenRegion = ''; });

async function chooseLanguage(label: string) {
  await fireEvent.press(screen.getByLabelText(en.language));
  await fireEvent.press(screen.getByLabelText(label));
}

function textOrder(node: unknown, out: string[] = []): string[] {
  if (typeof node === 'string') out.push(node);
  else if (Array.isArray(node)) node.forEach((n) => textOrder(n, out));
  else if (node && typeof node === 'object') textOrder((node as { children?: unknown }).children, out);
  return out;
}

test('the account section comes first', async () => {
  await renderSettings();
  await screen.findByText(en.createAccount);
  const texts = textOrder(screen.toJSON());
  expect(texts.indexOf(en.account)).toBeGreaterThanOrEqual(0);
  expect(texts.indexOf(en.account)).toBeLessThan(texts.indexOf(en.region));
  expect(texts.indexOf(en.region)).toBeLessThan(texts.indexOf(en.language));
});

test('the legal notice closes the screen, in both languages', async () => {
  await renderSettings();
  await screen.findByText(en.createAccount);
  const last = () => textOrder(screen.toJSON()).slice(-1);
  expect(last()).toEqual([en.legalNotice]);
  expect(en.legalNotice).toContain('not affiliated with');
  await chooseLanguage('Español');
  await waitFor(() => expect(last()).toEqual([es.legalNotice]));
  expect(es.legalNotice).toContain('sin afiliación');
});

test('favourite genres open their own screen', async () => {
  await renderSettings();
  await fireEvent.press(await screen.findByRole('button', { name: en.genresSetting }));
  expect(mockPush).toHaveBeenCalledWith('/genres');
});

test('covering offensive words is on and can be turned off', async () => {
  await renderSettings();
  const toggle = await screen.findByTestId('settings-offensive');
  expect(toggle.props.value).toBe(true);
  await fireEvent(toggle, 'valueChange', false);
  expect(screen.getByTestId('settings-offensive').props.value).toBe(false);
});
test('Reports only shows to a moderator', async () => {
  await renderSettings();
  await screen.findByTestId('settings-offensive');
  expect(screen.queryByRole('button', { name: en.reportsTitle })).toBeNull();
  const check = jest.fn();
  await screen.unmount();
  await renderSettings(undefined, true, undefined, null, { ...fakeReports, moderator: true, checkModerator: check });
  await fireEvent.press(await screen.findByRole('button', { name: en.reportsTitle }));
  expect(check).toHaveBeenCalled();
  expect(mockPush).toHaveBeenLastCalledWith('/reports');
});

test('the rotate switch reflects and changes the setting', async () => {
  await renderSettings();
  const sw = await screen.findByRole('switch', { name: en.rotateSetting });
  expect(sw.props.value).toBe(true);
  expect(screen.getByText(en.rotateSettingHint)).toBeTruthy();
  await fireEvent(sw, 'valueChange', false);
  await waitFor(() => expect(screen.getByRole('switch', { name: en.rotateSetting }).props.value).toBe(false));
  expect(es.rotateSetting).toBe('Girar para pantalla completa');
});

test('region is a dropdown', async () => {
  await renderSettings();
  expect(screen.getByText('United States (USD)')).toBeTruthy();
  expect(screen.queryByText('Spain (EUR)')).toBeNull();
  await fireEvent.press(screen.getByLabelText(en.region));
  expect(screen.getByLabelText('United States (USD)').props.accessibilityState).toMatchObject({ selected: true });
  expect(screen.getByLabelText('Spain (EUR)').props.accessibilityState).toMatchObject({ selected: false });
  expect(screen.getAllByTestId(/^settings-region-option-/)).toHaveLength(13);
  await fireEvent.press(screen.getByLabelText('Japan (JPY)'));
  await waitFor(() => expect(seenRegion).toBe('jp'));
  expect(screen.queryByText('Spain (EUR)')).toBeNull();
  expect(screen.getByText('Japan (JPY)')).toBeTruthy();
});

test('language is a dropdown', async () => {
  await renderSettings();
  expect(screen.queryByLabelText('Español')).toBeNull();
  await fireEvent.press(screen.getByLabelText(en.language));
  expect(screen.getByLabelText('English').props.accessibilityState).toMatchObject({ selected: true });
  await fireEvent.press(screen.getByLabelText('Español'));
  expect(await screen.findByText('Ajustes')).toBeTruthy();
  expect(screen.queryByLabelText('English')).toBeNull();
});

test('tapping outside the list closes it without changing anything', async () => {
  await renderSettings();
  await fireEvent.press(screen.getByLabelText(en.region));
  await fireEvent.press(screen.getByTestId('settings-region-backdrop'));
  expect(screen.queryByLabelText('Spain (EUR)')).toBeNull();
  expect(seenRegion).toBe('us');
});

test('back button goes back', async () => {
  await renderSettings();
  await fireEvent.press(screen.getByLabelText(en.back));
  expect(mockBack).toHaveBeenCalled();
});

test('anonymous user can register with email; errors are explained', async () => {
  const svc = fakeAuthService({ existing: { 'taken@x.com': 'secret1' } });
  await renderSettings(svc);
  const email = await screen.findByPlaceholderText(en.email);
  const password = screen.getByPlaceholderText(en.password);

  await fireEvent.changeText(screen.getByPlaceholderText(en.usernamePlaceholder), 'juan');
  await fireEvent.changeText(email, 'nope');
  await fireEvent.changeText(password, 'secret1');
  await fireEvent.press(screen.getByText(en.createAccount));
  expect(await screen.findByText(en.authErrors['invalid-email'])).toBeTruthy();

  // Short password is rejected before reaching the service.
  const spy = jest.spyOn(svc, 'linkEmail');
  await fireEvent.changeText(email, 'new@x.com');
  await fireEvent.changeText(password, '123');
  await fireEvent.press(screen.getByText(en.createAccount));
  expect(await screen.findByText(en.authErrors['weak-password'])).toBeTruthy();
  expect(spy).not.toHaveBeenCalled();

  // Email already registered: message, and signing in with the same fields works.
  await fireEvent.changeText(email, 'taken@x.com');
  await fireEvent.changeText(password, 'secret1');
  await fireEvent.press(screen.getByText(en.createAccount));
  expect(await screen.findByText(en.authErrors['email-in-use'])).toBeTruthy();
  await fireEvent.press(screen.getByText(en.signIn));
  expect(await screen.findByText('taken@x.com')).toBeTruthy();
  expect(screen.getByText(en.signOut)).toBeTruthy();
});

test('anonymous user registers successfully and sees the email', async () => {
  await renderSettings();
  await fireEvent.changeText(await screen.findByPlaceholderText(en.email), 'me@x.com');
  await fireEvent.changeText(screen.getByPlaceholderText(en.password), 'secret1');
  await fireEvent.changeText(screen.getByPlaceholderText(en.usernamePlaceholder), 'Juan');
  await fireEvent.press(screen.getByText(en.createAccount));
  expect(await screen.findByText('me@x.com')).toBeTruthy();
  expect(screen.getByText(en.signOut)).toBeTruthy();
  expect(screen.queryByPlaceholderText(en.password)).toBeNull();
});

test('wrong credentials are explained', async () => {
  await renderSettings();
  await fireEvent.changeText(await screen.findByPlaceholderText(en.email), 'a@x.com');
  await fireEvent.changeText(screen.getByPlaceholderText(en.password), 'secret1');
  await fireEvent.press(screen.getByText(en.signIn));
  expect(await screen.findByText(en.authErrors['wrong-credentials'])).toBeTruthy();
});

test('signed-in user can sign out and request a password reset', async () => {
  const svc = fakeAuthService({ existing: { 'me@x.com': 'secret1' }, verified: ['me@x.com'] });
  const reset = jest.spyOn(svc, 'sendPasswordReset');
  await renderSettings(svc);
  await fireEvent.changeText(await screen.findByPlaceholderText(en.email), 'me@x.com');
  await fireEvent.changeText(screen.getByPlaceholderText(en.password), 'secret1');
  await fireEvent.press(screen.getByText(en.signIn));
  await screen.findByText(en.signOut);

  await fireEvent.press(screen.getByText(en.resetPassword));
  expect(await screen.findByText(en.resetSent('me@x.com'))).toBeTruthy();
  expect(reset).toHaveBeenCalledWith('me@x.com');

  await fireEvent.press(screen.getByText(en.signOut));
  // Signing out falls back to a fresh anonymous user: the form is back.
  expect(await screen.findByText(en.createAccount)).toBeTruthy();
});

describe('signing out with changes that cannot be saved', () => {
  let save: jest.Mock;
  function Unsaved() { useBeforeSignOut(save); return null; }
  const open = async () => {
    const svc = fakeAuthService({ existing: { 'me@x.com': 'secret1' }, verified: ['me@x.com'] });
    await renderSettings(svc, true, fakeIdentityRemote(), <Unsaved />);
    await fireEvent.changeText(await screen.findByPlaceholderText(en.email), 'me@x.com');
    await fireEvent.changeText(screen.getByPlaceholderText(en.password), 'secret1');
    await fireEvent.press(screen.getByText(en.signIn));
    await fireEvent.press(await screen.findByText(en.signOut));
  };

  test('says so and Cancel keeps the session', async () => {
    save = jest.fn().mockRejectedValue(new Error('offline'));
    await open();
    expect(await screen.findByText(en.unsavedChanges)).toBeTruthy();
    await fireEvent.press(screen.getByText(en.cancel));
    expect(screen.queryByText(en.unsavedChanges)).toBeNull();
    expect(screen.getByText(en.signOut)).toBeTruthy();
  });

  test('Retry tries again and signs out once it works', async () => {
    save = jest.fn().mockRejectedValueOnce(new Error('offline')).mockResolvedValue(undefined);
    await open();
    await fireEvent.press(await screen.findByText(en.retry));
    expect(await screen.findByText(en.createAccount)).toBeTruthy();
    expect(save).toHaveBeenCalledTimes(2);
  });

  test('Sign out anyway signs out without saving', async () => {
    save = jest.fn().mockRejectedValue(new Error('offline'));
    await open();
    await fireEvent.press(await screen.findByText(en.signOutAnyway));
    expect(await screen.findByText(en.createAccount)).toBeTruthy();
    expect(save).toHaveBeenCalledTimes(1);
  });

  test('the button shows that it is saving and cannot be pressed twice', async () => {
    let finish!: () => void;
    save = jest.fn(() => new Promise<void>((r) => { finish = r; }));
    await open();
    await fireEvent.press(await screen.findByText(en.savingChanges));
    expect(save).toHaveBeenCalledTimes(1);
    await act(async () => { finish(); });
    expect(await screen.findByText(en.createAccount)).toBeTruthy();
  });
});

test('offline shows a notice and retry', async () => {
  await renderSettings(undefined, false);
  expect(screen.getByText(en.accountUnavailable)).toBeTruthy();
  expect(screen.getByText(en.retry)).toBeTruthy();
  expect(screen.queryByText(en.createAccount)).toBeNull();
});

test('account texts follow the language', async () => {
  await renderSettings();
  await chooseLanguage('Español');
  expect(await screen.findByText(es.createAccount)).toBeTruthy();
});

async function signInAs() {
  await fireEvent.changeText(await screen.findByPlaceholderText(en.email), 'me@x.com');
  await fireEvent.changeText(screen.getByPlaceholderText(en.password), 'secret1');
  await fireEvent.press(screen.getByText(en.signIn));
  await screen.findByText(en.signOut);
}

test('a registered account shows its initial and @name; changing to a taken name shows the error', async () => {
  const svc = fakeAuthService({ existing: { 'me@x.com': 'secret1' }, verified: ['me@x.com'] });
  await renderSettings(svc, true, fakeIdentityRemote({ juan: 'user-2', maria: 'other' }));
  await signInAs();
  expect(await screen.findByText('@juan')).toBeTruthy();
  expect(screen.getByText('J', { includeHiddenElements: true })).toBeTruthy();

  await fireEvent.press(screen.getByText(en.changeName));
  const input = await screen.findByPlaceholderText(en.usernamePlaceholder);
  await fireEvent.changeText(input, 'Maria');
  expect(await screen.findByText(en.usernameErrors.taken)).toBeTruthy();
  await fireEvent.press(screen.getByText(en.cancel));
  expect(screen.getByText('@juan')).toBeTruthy();
});

test('a name lost at confirm time shows the error and keeps the old name', async () => {
  const svc = fakeAuthService({ existing: { 'me@x.com': 'secret1' }, verified: ['me@x.com'] });
  const remote = fakeIdentityRemote({ juan: 'user-2' });
  await renderSettings(svc, true, remote);
  await signInAs();
  await screen.findByText('@juan');
  await fireEvent.press(screen.getByText(en.changeName));
  remote.stealOnWrite.add('maria');
  await fireEvent.changeText(await screen.findByPlaceholderText(en.usernamePlaceholder), 'maria');
  await fireEvent.press(screen.getByText(en.done));
  expect(await screen.findByText(en.usernameErrors.taken)).toBeTruthy();
  expect(screen.getByText('@juan')).toBeTruthy();
});

test('format problems show at once without reading availability', async () => {
  const remote = fakeIdentityRemote();
  await renderSettings(undefined, true, remote);
  await fireEvent.changeText(await screen.findByPlaceholderText(en.usernamePlaceholder), 'Juan Perez');
  expect(await screen.findByText(en.usernameErrors.chars)).toBeTruthy();
  await fireEvent.changeText(screen.getByPlaceholderText(en.usernamePlaceholder), 'ju');
  expect(await screen.findByText(en.usernameErrors.length)).toBeTruthy();
  await new Promise((r) => setTimeout(r, 500));
  expect(remote.calls).toEqual([]);
});

test('an available name is checked once, 400 ms after the last key', async () => {
  const remote = fakeIdentityRemote({ juan: 'other' });
  await renderSettings(undefined, true, remote);
  const input = await screen.findByPlaceholderText(en.usernamePlaceholder);
  await fireEvent.changeText(input, 'jua');
  await fireEvent.changeText(input, 'juan');
  expect(remote.calls).toEqual([]);
  expect(await screen.findByText(en.usernameErrors.taken)).toBeTruthy();
  expect(remote.calls).toEqual(['available:juan']);
});

test('registering with a taken name explains it and does not create the account', async () => {
  const svc = fakeAuthService();
  const link = jest.spyOn(svc, 'linkEmail');
  await renderSettings(svc, true, fakeIdentityRemote({ juan: 'other' }));
  await fireEvent.changeText(await screen.findByPlaceholderText(en.email), 'me@x.com');
  await fireEvent.changeText(screen.getByPlaceholderText(en.password), 'secret1');
  await fireEvent.changeText(screen.getByPlaceholderText(en.usernamePlaceholder), 'juan');
  await fireEvent.press(screen.getByText(en.createAccount));
  expect(await screen.findByText(en.usernameErrors.taken)).toBeTruthy();
  expect(link).not.toHaveBeenCalled();
});

test('a registered account without a name can choose one', async () => {
  const svc = fakeAuthService({ existing: { 'me@x.com': 'secret1' }, verified: ['me@x.com'] });
  const remote = fakeIdentityRemote();
  await renderSettings(svc, true, remote);
  await signInAs();
  await fireEvent.press(await screen.findByText(en.chooseUsername));
  await fireEvent.changeText(await screen.findByPlaceholderText(en.usernamePlaceholder), 'Maria');
  await fireEvent.press(screen.getByText(en.done));
  expect(await screen.findByText('@maria')).toBeTruthy();
  expect(remote.calls).toContain('reserve:user-2:maria');
});

test('username texts follow the language', async () => {
  await renderSettings();
  await chooseLanguage('Español');
  expect(await screen.findByPlaceholderText(es.usernamePlaceholder)).toBeTruthy();
});

test('an unverified account sees how to verify', async () => {
  const svc = fakeAuthService({ existing: { 'me@x.com': 'secret1' } });
  await renderSettings(svc);
  await signInAs();
  expect(screen.getByText(en.verifyEmailPrompt('me@x.com'))).toBeTruthy();
  await fireEvent.press(screen.getByText(en.resendEmail));
  expect(await screen.findByText(en.emailSent)).toBeTruthy();
  expect(svc.verificationsSent).toBe(1);

  svc.failVerification = 'too-many-requests';
  await fireEvent.press(screen.getByText(en.resendEmail));
  expect(await screen.findByText(en.waitBeforeResend)).toBeTruthy();
  expect(screen.queryByText(en.emailSent)).toBeNull();
  expect(svc.verificationsSent).toBe(1);
});

test('an unverified account sees the username it is holding', async () => {
  const svc = fakeAuthService();
  await renderSettings(svc);
  await fireEvent.changeText(await screen.findByPlaceholderText(en.email), 'me@x.com');
  await fireEvent.changeText(screen.getByPlaceholderText(en.password), 'secret1');
  await fireEvent.changeText(screen.getByPlaceholderText(en.usernamePlaceholder), 'juan');
  await fireEvent.press(screen.getByText(en.createAccount));
  expect(await screen.findByText(en.usernameHeld('juan'))).toBeTruthy();
  svc.verify('me@x.com');
  await fireEvent.press(screen.getByText(en.iVerified));
  await waitFor(() => expect(screen.queryByText(en.usernameHeld('juan'))).toBeNull());
  expect(await screen.findByText('@juan')).toBeTruthy();
});

test("I've verified it reloads the account", async () => {
  const svc = fakeAuthService({ existing: { 'me@x.com': 'secret1' } });
  await renderSettings(svc);
  await signInAs();
  await fireEvent.press(screen.getByText(en.iVerified));
  expect(await screen.findByText(en.notVerifiedYet)).toBeTruthy();
  expect(screen.getByText(en.verifyEmailPrompt('me@x.com'))).toBeTruthy();

  svc.verify('me@x.com');
  await fireEvent.press(screen.getByText(en.iVerified));
  await waitFor(() => expect(screen.queryByText(en.verifyEmailPrompt('me@x.com'))).toBeNull());
  expect(screen.queryByText(en.notVerifiedYet)).toBeNull();
});

test('a verified account does not see the verification block', async () => {
  const svc = fakeAuthService({ existing: { 'me@x.com': 'secret1' }, verified: ['me@x.com'] });
  await renderSettings(svc);
  await signInAs();
  expect(screen.queryByText(en.resendEmail)).toBeNull();
});

test('Delete account is only there with an account, and opens the dialog', async () => {
  await renderSettings();
  await screen.findByText(en.createAccount);
  expect(screen.queryByText(en.deleteAccount)).toBeNull();
  await screen.unmount();
  const svc = fakeAuthService({ existing: { 'a@b.co': 'secret1' } });
  await svc.signInEmail('a@b.co', 'secret1');
  await renderSettings(svc);
  await fireEvent.press(await screen.findByText(en.deleteAccount));
  expect(screen.getByText(en.deleteAccountWarning)).toBeTruthy();
});

test('the privacy policy opens in the language of the app', async () => {
  const open = jest.spyOn(Linking, 'openURL').mockResolvedValue(undefined);
  await renderSettings();
  await fireEvent.press(await screen.findByLabelText(en.privacyPolicy));
  expect(open).toHaveBeenLastCalledWith('https://jadm03.github.io/GameFeed/privacy/');
  await chooseLanguage('Español');
  await fireEvent.press(screen.getByLabelText(es.privacyPolicy));
  expect(open).toHaveBeenLastCalledWith('https://jadm03.github.io/GameFeed/es/privacy/');
  open.mockRestore();
});

test('coming back to the app re-checks an unverified account', async () => {
  const app = fakeAppState();
  try {
    const svc = fakeAuthService({ existing: { 'me@x.com': 'secret1' } });
    await renderSettings(svc);
    await signInAs();
    svc.verify('me@x.com');
    await act(async () => app.emit('background'));
    await act(async () => app.emit('active'));
    await waitFor(() => expect(screen.queryByText(en.verifyEmailPrompt('me@x.com'))).toBeNull());
  } finally {
    app.restore();
  }
});
