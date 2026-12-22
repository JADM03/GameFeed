import { act, fireEvent, screen, waitFor } from '@testing-library/react-native';
import { AuthProvider, useAuth, type AuthApi } from '../src/auth/AuthProvider';
import { en } from '../src/i18n/strings';
import { IdentityProvider, useIdentity, type Identity } from '../src/social/IdentityProvider';
import { UsernameFormatError, UsernameTakenError } from '../src/social/username';
import { fakeAuthService, fakeIdentityRemote, memoryStore, renderWithSettings, type FakeAuthService, type FakeIdentityRemote } from './helpers';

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

async function mount(svc: FakeAuthService = fakeAuthService(), remote: FakeIdentityRemote = fakeIdentityRemote(), store = memoryStore()) {
  await renderWithSettings(
    <AuthProvider service={svc}>
      <IdentityProvider remote={remote} store={store}><Probe /></IdentityProvider>
    </AuthProvider>,
  );
  await waitFor(() => expect(auth.status).toBe('ready'));
  return { svc, remote, store };
}

test('anonymous: status none and no profile read', async () => {
  const { remote } = await mount();
  expect(identity).toMatchObject({ status: 'none', username: null });
  expect(remote.calls.filter((c) => c.startsWith('load'))).toEqual([]);
});

test('registering an unverified account keeps the name pending and reserves nothing', async () => {
  const { svc, remote, store } = await mount();
  const uid = svc.current()!.uid;
  await act(() => identity.register('a@b.co', 'secret1', ' Juan_99 '));
  expect(remote.calls).toEqual(['available:juan_99']);
  expect(remote.names[uid]).toBeUndefined();
  expect(svc.verificationsSent).toBe(1);
  expect(identity).toMatchObject({ status: 'none', username: null });
  expect(await store.getItem(`pendingUsername:${uid}`)).toBe('juan_99');
});

test('the pending name is reserved once the email is verified', async () => {
  const { svc, remote, store } = await mount();
  const uid = svc.current()!.uid;
  await act(() => identity.register('a@b.co', 'secret1', 'juan'));
  svc.verify('a@b.co');
  await act(() => auth.reloadUser());
  await waitFor(() => expect(identity).toMatchObject({ status: 'ready', username: 'juan' }));
  expect(remote.names[uid]).toBe('juan');
  expect(await store.getItem(`pendingUsername:${uid}`)).toBeNull();
});

test('the name being held is exposed until the email is verified, also after a restart', async () => {
  const store = memoryStore();
  const first = await mount(undefined, undefined, store);
  expect(identity.pendingUsername).toBeNull();
  await act(() => identity.register('a@b.co', 'secret1', ' Juan_99 '));
  await waitFor(() => expect(identity.pendingUsername).toBe('juan_99'));
  await screen.unmount();
  const { svc } = await mount(first.svc, first.remote, store);
  await waitFor(() => expect(identity.pendingUsername).toBe('juan_99'));
  svc.verify('a@b.co');
  await act(() => auth.reloadUser());
  await waitFor(() => expect(identity).toMatchObject({ status: 'ready', username: 'juan_99', pendingUsername: null }));
});

test('a registered account with nothing held has no pending name', async () => {
  const svc = fakeAuthService({ existing: { 'b@b.co': 'secret1' } });
  await mount(svc);
  await act(() => auth.signIn('b@b.co', 'secret1'));
  expect(identity.pendingUsername).toBeNull();
});

test('a pending name that was taken meanwhile is dropped', async () => {
  const { svc, remote, store } = await mount();
  const uid = svc.current()!.uid;
  await act(() => identity.register('a@b.co', 'secret1', 'juan'));
  remote.stealOnWrite.add('juan');
  svc.verify('a@b.co');
  await act(() => auth.reloadUser());
  await waitFor(() => expect(identity).toMatchObject({ status: 'ready', username: null }));
  expect(await store.getItem(`pendingUsername:${uid}`)).toBeNull();
});

test('the pending name survives a restart', async () => {
  const store = memoryStore();
  const first = await mount(undefined, undefined, store);
  const uid = first.svc.current()!.uid;
  await act(() => identity.register('a@b.co', 'secret1', 'juan'));
  await screen.unmount();
  const { svc, remote } = await mount(first.svc, first.remote, store);
  expect(identity.status).toBe('none');
  svc.verify('a@b.co');
  await act(() => auth.reloadUser());
  await waitFor(() => expect(identity).toMatchObject({ status: 'ready', username: 'juan' }));
  expect(remote.names[uid]).toBe('juan');
});

test('a pending name is not reserved for another account', async () => {
  const svc = fakeAuthService({ existing: { 'b@b.co': 'secret1' }, verified: ['b@b.co'] });
  const { remote } = await mount(svc);
  await act(() => identity.register('a@b.co', 'secret1', 'juan'));
  await act(() => auth.signOut());
  await act(() => auth.signIn('b@b.co', 'secret1'));
  await waitFor(() => expect(identity.status).toBe('ready'));
  expect(identity.username).toBeNull();
  expect(remote.calls.some((c) => c.startsWith('reserve'))).toBe(false);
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

test('asking for the name while the profile loads says so and opens no dialog', async () => {
  const svc = fakeAuthService({ existing: { 'a@b.co': 'secret1' }, verified: ['a@b.co'] });
  const remote = fakeIdentityRemote({ juan: 'user-2' });
  let reads = 0;
  remote.loadProfile = () => { reads += 1; return new Promise(() => {}); };
  await mount(svc, remote);
  await act(() => auth.signIn('a@b.co', 'secret1'));
  expect(identity.status).toBe('loading');
  let name: string | null | undefined;
  await act(async () => { name = await identity.requireUsername(); });
  expect(name).toBeNull();
  expect(screen.getByText(en.profileLoading)).toBeTruthy();
  expect(screen.queryByText(en.chooseUsername)).toBeNull();
  expect(reads).toBe(1);
});

test('asking for the name after a failed profile read tries it again', async () => {
  const svc = fakeAuthService({ existing: { 'a@b.co': 'secret1' }, verified: ['a@b.co'] });
  const remote = fakeIdentityRemote({ juan: 'user-2' });
  const load = remote.loadProfile.bind(remote);
  let fail = true;
  remote.loadProfile = async (uid) => { if (fail) throw new Error('unavailable'); return load(uid); };
  await mount(svc, remote);
  await act(() => auth.signIn('a@b.co', 'secret1'));
  expect(identity.status).toBe('loading');
  fail = false;
  await act(async () => { await identity.requireUsername(); });
  await waitFor(() => expect(identity).toMatchObject({ status: 'ready', username: 'juan' }));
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
