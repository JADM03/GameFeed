import { act, renderHook, waitFor } from '@testing-library/react-native';
import { AuthProvider, useAuth, useReadySession } from '../src/auth/AuthProvider';
import { authWrapper, fakeAppState, fakeAuthService } from './helpers';

let appState: ReturnType<typeof fakeAppState>;
beforeEach(() => { appState = fakeAppState(); });
afterEach(() => { appState.restore(); });

const setup = async (svc = fakeAuthService()) => ({
  svc,
  ...(await renderHook(() => useAuth(), { wrapper: authWrapper(svc) })),
});

test('starts an anonymous session automatically', async () => {
  const { result } = await setup();
  await waitFor(() => expect(result.current.status).toBe('ready'));
  expect(result.current.status === 'ready' && result.current.user.anonymous).toBe(true);
});

test('offline at start: status offline, retry signs in later', async () => {
  const { svc, result } = await setup(fakeAuthService({ failAnonymous: 'network' }));
  await waitFor(() => expect(result.current.status).toBe('offline'));
  svc.failAnonymous = null;
  await act(async () => result.current.retry());
  await waitFor(() => expect(result.current.status).toBe('ready'));
});

test('coming back to the foreground while offline retries', async () => {
  const { svc, result } = await setup(fakeAuthService({ failAnonymous: 'network' }));
  await waitFor(() => expect(result.current.status).toBe('offline'));
  svc.failAnonymous = null;
  await act(async () => appState.emit('background'));
  await act(async () => appState.emit('active'));
  await waitFor(() => expect(result.current.status).toBe('ready'));
});

test('register links the anonymous account (same uid)', async () => {
  const { result } = await setup();
  await waitFor(() => expect(result.current.status).toBe('ready'));
  const uid = result.current.status === 'ready' ? result.current.user.uid : '';
  await act(() => result.current.register('a@b.co', 'secret1'));
  expect(result.current).toMatchObject({ status: 'ready', user: { uid, email: 'a@b.co', anonymous: false } });
});

test('register with an email in use rejects with email-in-use', async () => {
  const { result } = await setup(fakeAuthService({ existing: { 'a@b.co': 'secret1' } }));
  await waitFor(() => expect(result.current.status).toBe('ready'));
  await expect(result.current.register('a@b.co', 'x12345')).rejects.toMatchObject({ code: 'email-in-use' });
});

test('sign in with wrong credentials rejects, right ones switch the account', async () => {
  const { result } = await setup(fakeAuthService({ existing: { 'a@b.co': 'secret1' } }));
  await waitFor(() => expect(result.current.status).toBe('ready'));
  await expect(result.current.signIn('a@b.co', 'nope')).rejects.toMatchObject({ code: 'wrong-credentials' });
  await act(() => result.current.signIn('a@b.co', 'secret1'));
  expect(result.current).toMatchObject({ status: 'ready', user: { email: 'a@b.co', anonymous: false } });
});

test('sign out returns to a new anonymous session', async () => {
  const { result } = await setup();
  await waitFor(() => expect(result.current.status).toBe('ready'));
  await act(() => result.current.register('a@b.co', 'secret1'));
  const uid = result.current.status === 'ready' ? result.current.user.uid : '';
  await act(() => result.current.signOut());
  await waitFor(() => expect(result.current.status === 'ready' && result.current.user.anonymous).toBe(true));
  expect(result.current.status === 'ready' && result.current.user.uid).not.toBe(uid);
});

test('not configured and no service: stays offline and retry is a no-op', async () => {
  const { result } = await renderHook(() => useAuth(), {
    wrapper: ({ children }) => <AuthProvider enabled={false}>{children}</AuthProvider>,
  });
  expect(result.current.status).toBe('offline');
  await act(async () => result.current.retry());
  expect(result.current.status).toBe('offline');
  await expect(result.current.register('a@b.co', 'secret1')).rejects.toMatchObject({ code: 'network' });
});

test('retry never replaces a registered session', async () => {
  const { svc, result } = await setup();
  await waitFor(() => expect(result.current.status).toBe('ready'));
  await act(() => result.current.register('a@b.co', 'secret1'));
  const before = result.current;
  const spy = jest.spyOn(svc, 'signInAnonymously');
  await act(async () => result.current.retry());
  expect(spy).not.toHaveBeenCalled();
  expect(result.current).toMatchObject({ status: 'ready', user: { uid: before.status === 'ready' ? before.user.uid : '', email: 'a@b.co', anonymous: false } });
});

test('linking an email sends a verification email', async () => {
  const svc = fakeAuthService();
  const { result } = await setup(svc);
  await waitFor(() => expect(result.current.status).toBe('ready'));
  await act(() => result.current.register('a@b.co', 'secret1'));
  expect(svc.verificationsSent).toBe(1);
  expect(result.current).toMatchObject({ status: 'ready', user: { emailVerified: false } });
});

test('reloadUser picks up a verified email', async () => {
  const svc = fakeAuthService();
  const { result } = await renderHook(() => ({ auth: useAuth(), session: useReadySession() }), { wrapper: authWrapper(svc) });
  await waitFor(() => expect(result.current.session).not.toBeNull());
  await act(() => result.current.auth.register('a@b.co', 'secret1'));
  svc.verify('a@b.co');
  expect(result.current.session?.verified).toBe(false);
  await act(() => result.current.auth.reloadUser());
  expect(result.current.session?.verified).toBe(true);
});

describe('coming back to the foreground', () => {
  const background = async () => { await act(async () => appState.emit('background')); await act(async () => appState.emit('active')); };
  const setupSession = async (svc: ReturnType<typeof fakeAuthService>) => {
    const view = await renderHook(() => ({ auth: useAuth(), session: useReadySession() }), { wrapper: authWrapper(svc) });
    await waitFor(() => expect(view.result.current.session).not.toBeNull());
    return view;
  };

  test('re-checks an account whose email is not verified yet, anywhere in the app', async () => {
    const svc = fakeAuthService();
    const { result } = await setupSession(svc);
    await act(() => result.current.auth.register('a@b.co', 'secret1'));
    svc.verify('a@b.co');
    expect(result.current.session?.verified).toBe(false);
    await background();
    await waitFor(() => expect(result.current.session?.verified).toBe(true));
  });

  test('does not reload an anonymous session', async () => {
    const svc = fakeAuthService();
    const reload = jest.spyOn(svc, 'reloadUser');
    await setupSession(svc);
    await background();
    expect(reload).not.toHaveBeenCalled();
  });

  test('does not reload a verified account', async () => {
    const svc = fakeAuthService({ existing: { 'a@b.co': 'secret1' }, verified: ['a@b.co'] });
    const reload = jest.spyOn(svc, 'reloadUser');
    const { result } = await setupSession(svc);
    await act(() => result.current.auth.signIn('a@b.co', 'secret1'));
    await background();
    expect(reload).not.toHaveBeenCalled();
  });

  test('a failed re-check is ignored', async () => {
    const svc = fakeAuthService();
    const { result } = await setupSession(svc);
    await act(() => result.current.auth.register('a@b.co', 'secret1'));
    jest.spyOn(svc, 'reloadUser').mockRejectedValue(new Error('offline'));
    await background();
    expect(result.current.session?.verified).toBe(false);
  });
});
