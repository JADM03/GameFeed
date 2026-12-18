import { act, fireEvent, screen, waitFor } from '@testing-library/react-native';
import { AuthProvider, useAuth, type AuthApi } from '../src/auth/AuthProvider';
import { en } from '../src/i18n/strings';
import { IdentityProvider, useIdentity, type Identity } from '../src/social/IdentityProvider';
import { UsernameFormatError, UsernameTakenError } from '../src/social/username';
import { fakeAuthService, fakeIdentityRemote, renderWithSettings, type FakeAuthService, type FakeIdentityRemote } from './helpers';

let appState: ReturnType<typeof import('./helpers').fakeAppState> | undefined;
// The retry test mocks AppState; its tree unmounts after the test and still needs the mocked subscription, so it is restored once the file is done.
afterAll(() => { appState?.restore(); });

let identity: Identity;
let auth: AuthApi;
function Probe() {
  identity = useIdentity();
  auth = useAuth();
  return null;
}

async function mount(svc: FakeAuthService = fakeAuthService(), remote: FakeIdentityRemote = fakeIdentityRemote()) {
  await renderWithSettings(
    <AuthProvider service={svc}>
      <IdentityProvider remote={remote}><Probe /></IdentityProvider>
    </AuthProvider>,
  );
  await waitFor(() => expect(auth.status).toBe('ready'));
  return { svc, remote };
}

test('anonymous: status none and no profile read', async () => {
  const { remote } = await mount();
  expect(identity).toMatchObject({ status: 'none', username: null });
  expect(remote.calls.filter((c) => c.startsWith('load'))).toEqual([]);
});

test('register checks the name, links, refreshes the token and reserves, in that order', async () => {
  const { svc, remote } = await mount();
  const order: string[] = [];
  const link = svc.linkEmail.bind(svc);
  svc.linkEmail = async (e, p) => { order.push('link'); await link(e, p); };
  const refresh = svc.refreshToken.bind(svc);
  svc.refreshToken = async () => { order.push('refresh'); await refresh(); };
  const reserve = remote.reserve.bind(remote);
  remote.reserve = async (u, n) => { order.push(`reserve:${n}`); await reserve(u, n); };
  const uid = svc.current()!.uid;

  await act(() => identity.register('a@b.co', 'secret1', ' Juan_99 '));
  expect(order).toEqual(['link', 'refresh', 'reserve:juan_99']);
  expect(remote.calls[0]).toBe('available:juan_99');
  expect(remote.names[uid]).toBe('juan_99');
  expect(identity).toMatchObject({ status: 'ready', username: 'juan_99' });
});

test('a name that is already taken stops before linking anything', async () => {
  const { svc } = await mount(undefined, fakeIdentityRemote({ juan: 'someone' }));
  const link = jest.spyOn(svc, 'linkEmail');
  await expect(identity.register('a@b.co', 'secret1', 'Juan')).rejects.toBeInstanceOf(UsernameTakenError);
  expect(link).not.toHaveBeenCalled();
  expect(identity.status).toBe('none');
});

test('a name with spaces is rejected before any read or link', async () => {
  const { svc, remote } = await mount();
  const link = jest.spyOn(svc, 'linkEmail');
  await expect(identity.register('a@b.co', 'secret1', 'Juan Perez')).rejects.toBeInstanceOf(UsernameFormatError);
  expect(link).not.toHaveBeenCalled();
  expect(remote.calls).toEqual([]);
});

test('losing the race for the name keeps the account and opens the username prompt', async () => {
  const remote = fakeIdentityRemote();
  const { svc } = await mount(fakeAuthService({ verified: ['a@b.co'] }), remote);
  remote.stealOnWrite.add('juan');
  await act(() => identity.register('a@b.co', 'secret1', 'juan'));
  expect(svc.current()).toMatchObject({ email: 'a@b.co', anonymous: false });
  expect(identity).toMatchObject({ status: 'ready', username: null });
  expect(await screen.findByPlaceholderText(en.usernamePlaceholder)).toBeTruthy();

  await fireEvent.changeText(screen.getByPlaceholderText(en.usernamePlaceholder), 'Juan2');
  await fireEvent.press(screen.getByText(en.done));
  await waitFor(() => expect(identity.username).toBe('juan2'));
  expect(screen.queryByPlaceholderText(en.usernamePlaceholder)).toBeNull();
});

test('signing in loads the name and signing out clears it', async () => {
  const svc = fakeAuthService({ existing: { 'a@b.co': 'secret1' }, verified: ['a@b.co'] });
  await mount(svc, fakeIdentityRemote({ juan: 'user-2' }));
  await act(() => auth.signIn('a@b.co', 'secret1'));
  await waitFor(() => expect(identity).toMatchObject({ status: 'ready', username: 'juan' }));
  await act(() => auth.signOut());
  await waitFor(() => expect(identity).toMatchObject({ status: 'none', username: null }));
});

test('requireUsername returns the current name without a prompt', async () => {
  const svc = fakeAuthService({ existing: { 'a@b.co': 'secret1' }, verified: ['a@b.co'] });
  await mount(svc, fakeIdentityRemote({ juan: 'user-2' }));
  await act(() => auth.signIn('a@b.co', 'secret1'));
  await waitFor(() => expect(identity.username).toBe('juan'));
  await expect(identity.requireUsername()).resolves.toBe('juan');
  expect(screen.queryByPlaceholderText(en.usernamePlaceholder)).toBeNull();
});

test('requireUsername prompts a nameless account; choosing reserves, cancelling resolves null', async () => {
  const svc = fakeAuthService({ existing: { 'a@b.co': 'secret1' }, verified: ['a@b.co'] });
  const { remote } = await mount(svc);
  await act(() => auth.signIn('a@b.co', 'secret1'));
  await waitFor(() => expect(identity).toMatchObject({ status: 'ready', username: null }));

  let cancelled: Promise<string | null> = Promise.resolve('x');
  await act(async () => { cancelled = identity.requireUsername(); });
  await fireEvent.press(await screen.findByText(en.cancel));
  await expect(cancelled).resolves.toBeNull();

  let chosen: Promise<string | null> = Promise.resolve(null);
  await act(async () => { chosen = identity.requireUsername(); });
  await fireEvent.changeText(await screen.findByPlaceholderText(en.usernamePlaceholder), 'maria');
  await fireEvent.press(screen.getByText(en.done));
  await expect(chosen).resolves.toBe('maria');
  expect(remote.calls).toContain('reserve:user-2:maria');
});

test('renaming moves the reservation; a taken name rejects and keeps the old one', async () => {
  const svc = fakeAuthService({ existing: { 'a@b.co': 'secret1' }, verified: ['a@b.co'] });
  const { remote } = await mount(svc, fakeIdentityRemote({ juan: 'user-2', maria: 'other' }));
  await act(() => auth.signIn('a@b.co', 'secret1'));
  await waitFor(() => expect(identity.username).toBe('juan'));
  await expect(identity.rename('Maria')).rejects.toBeInstanceOf(UsernameTakenError);
  expect(identity.username).toBe('juan');
  await act(() => identity.rename('Pedro'));
  expect(identity.username).toBe('pedro');
  expect(remote.calls).toContain('rename:user-2:juan:pedro');
});

test('a failed profile read is retried when the app becomes active again', async () => {
  const { fakeAppState } = require('./helpers') as typeof import('./helpers');
  const fake = fakeAppState();
  appState = fake;
  const svc = fakeAuthService({ existing: { 'a@b.co': 'secret1' }, verified: ['a@b.co'] });
  const remote = fakeIdentityRemote({ juan: 'user-2' });
  const load = remote.loadProfile.bind(remote);
  let fail = true;
  remote.loadProfile = async (uid) => { if (fail) throw new Error('offline'); return load(uid); };
  await mount(svc, remote);
  await act(() => auth.signIn('a@b.co', 'secret1'));
  await act(async () => {});
  expect(identity.status).toBe('loading');

  fail = false;
  await act(async () => fake.emit('background'));
  await act(async () => fake.emit('active'));
  await waitFor(() => expect(identity).toMatchObject({ status: 'ready', username: 'juan' }));
});

test('signing out while the reservation is in flight does not name the anonymous session', async () => {
  const remote = fakeIdentityRemote();
  const { svc } = await mount(undefined, remote);
  let release!: () => void;
  const gate = new Promise<void>((r) => { release = r; });
  const reserve = remote.reserve.bind(remote);
  remote.reserve = async (u, n) => { await gate; await reserve(u, n); };
  let done!: Promise<void>;
  await act(async () => { done = identity.register('a@b.co', 'secret1', 'juan'); });
  await waitFor(() => expect(svc.current()?.anonymous).toBe(false));
  await act(() => auth.signOut());
  await waitFor(() => expect(svc.current()?.anonymous).toBe(true));
  await act(async () => { release(); await done; });
  expect(identity).toMatchObject({ status: 'none', username: null });
});

test('an unverified account has no identity', async () => {
  const svc = fakeAuthService({ existing: { 'a@b.co': 'secret1' } });
  const remote = fakeIdentityRemote({ juan: 'user-2' });
  await mount(svc, remote);
  await act(() => auth.signIn('a@b.co', 'secret1'));
  expect(identity).toMatchObject({ status: 'none', username: null });
  expect(remote.calls.filter((c) => c.startsWith('load'))).toEqual([]);
  svc.verify('a@b.co');
  await act(() => auth.reloadUser());
  await waitFor(() => expect(identity).toMatchObject({ status: 'ready', username: 'juan' }));
});
