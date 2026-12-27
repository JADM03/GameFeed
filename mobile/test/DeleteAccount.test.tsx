import { act, fireEvent, screen, waitFor } from '@testing-library/react-native';
import { Text } from 'react-native';
import type { AccountEraser } from '../src/auth/accountEraser';
import { AuthProvider, useAccountDeleted, useAuth, useReadySession } from '../src/auth/AuthProvider';
import { CartProvider, useCart } from '../src/cart/CartProvider';
import { DeleteAccountProvider, useDeleteAccount } from '../src/components/DeleteAccount';
import { ToastProvider } from '../src/components/Toast';
import type { KeyValueStore } from '../src/data/catalogClient';
import { ProfileProvider } from '../src/feed/ProfileProvider';
import { en as copy } from '../src/i18n/strings';
import { fakeAuthService, fakeCartRemote, game, memoryStore, renderWithSettings, type FakeAuthService } from './helpers';

const KEY = 'deletingAccount';
let api: { auth: ReturnType<typeof useAuth>; session: ReturnType<typeof useReadySession>; cart: ReturnType<typeof useCart> };
let sessions: Array<string | null>;
let forgotten: string[];
const forget = (uid: string) => { forgotten.push(uid); };

function Probe() {
  api = { auth: useAuth(), session: useReadySession(), cart: useCart() };
  sessions.push(api.session?.uid ?? null);
  useAccountDeleted(forget);
  const ask = useDeleteAccount();
  return <Text onPress={ask}>open</Text>;
}

interface Setup { svc?: FakeAuthService; erase?: AccountEraser['erase']; store?: KeyValueStore; cartRemote?: ReturnType<typeof fakeCartRemote> }
async function setup({ svc = fakeAuthService({ existing: { 'a@b.co': 'secret1' } }), erase = async () => {}, store = memoryStore(), cartRemote = fakeCartRemote() }: Setup = {}) {
  await svc.signInEmail('a@b.co', 'secret1');
  const uid = svc.current()!.uid;
  await renderWithSettings(
    <AuthProvider service={svc} store={store} eraser={{ erase }}>
      <ProfileProvider store={memoryStore()}>
        <CartProvider store={memoryStore()} remote={cartRemote}>
          <ToastProvider><DeleteAccountProvider><Probe /></DeleteAccountProvider></ToastProvider>
        </CartProvider>
      </ProfileProvider>
    </AuthProvider>,
  );
  return { svc, uid, store, cartRemote };
}

async function confirm(password: string) {
  await fireEvent.changeText(screen.getByPlaceholderText(copy.yourPassword), password);
  await fireEvent.press(screen.getByText(copy.deleteAccountConfirm));
}

beforeEach(() => { sessions = []; forgotten = []; });

test('a wrong password erases nothing and lets you try again', async () => {
  const erase = jest.fn(async () => {});
  const { uid, store } = await setup({ erase });
  await fireEvent.press(screen.getByText('open'));
  expect(screen.getByText(copy.deleteAccountWarning)).toBeTruthy();
  await confirm('nope');
  expect(await screen.findByText(copy.wrongPassword)).toBeTruthy();
  expect(erase).not.toHaveBeenCalled();
  expect(await store.getItem(KEY)).toBeNull();
  expect(api.session?.uid).toBe(uid);
});

test('nothing is sent with an empty password, and Cancel closes', async () => {
  const erase = jest.fn(async () => {});
  await setup({ erase });
  await fireEvent.press(screen.getByText('open'));
  await fireEvent.press(screen.getByText(copy.deleteAccountConfirm));
  expect(erase).not.toHaveBeenCalled();
  await fireEvent.press(screen.getByText(copy.cancel));
  expect(screen.queryByText(copy.deleteAccountTitle)).toBeNull();
});

test('erases, deletes the sign-in, forgets this device and starts again without an account', async () => {
  let finish!: () => void;
  let progress!: (done: number, total: number) => void;
  const erase = jest.fn((_uid: string, onProgress?: (done: number, total: number) => void) => {
    progress = onProgress!;
    return new Promise<void>((resolve) => { finish = resolve; });
  });
  const { svc, uid, store, cartRemote } = await setup({ erase });
  await act(async () => { api.cart.toggle(game({ appid: 7 }), undefined, 'USD'); });
  await fireEvent.press(screen.getByText('open'));
  await confirm('secret1');
  await waitFor(() => expect(erase).toHaveBeenCalledWith(uid, expect.any(Function)));
  await act(async () => { progress(2, 5); });
  expect(screen.getByText(copy.deleteAccountProgress(40))).toBeTruthy();
  expect(await store.getItem(KEY)).toBe(uid);
  // Nobody has a session meanwhile, so nothing is written back.
  expect(api.session).toBeNull();
  const pushes = cartRemote.pushed.length;
  sessions = [];

  await act(async () => { finish(); });
  await waitFor(() => expect(api.session?.anonymous).toBe(true));
  expect(svc.existing).toEqual({});
  expect(forgotten).toEqual([uid]);
  expect(await store.getItem(KEY)).toBeNull();
  expect(sessions).not.toContain(uid);
  expect(api.cart.items).toEqual([]);
  expect(cartRemote.pushed.length).toBe(pushes);
  expect(screen.queryByText(copy.deleteAccountTitle)).toBeNull();
  expect(screen.getByText(copy.deleteAccountDone)).toBeTruthy();
});

test('the deleted session is not seen again while the new one is on its way', async () => {
  const svc = fakeAuthService({ existing: { 'a@b.co': 'secret1' }, failAnonymous: null });
  const { uid } = await setup({ svc });
  svc.failAnonymous = 'network';
  sessions = [];
  await act(async () => { await api.auth.deleteAccount('secret1'); });
  expect(sessions.at(-1)).toBeNull();
  expect(api.auth.status).toBe('offline');
  // Seen until the deletion starts, never after.
  expect(sessions.lastIndexOf(uid)).toBeLessThan(sessions.indexOf(null));
});

test('stopped halfway: says so, keeps the note and finishes on the next try', async () => {
  const erase = jest.fn(async () => {});
  erase.mockRejectedValueOnce(new Error('timeout'));
  const { uid, store } = await setup({ erase });
  await fireEvent.press(screen.getByText('open'));
  await confirm('secret1');
  expect(await screen.findByText(copy.deleteAccountFailed)).toBeTruthy();
  expect(screen.getByText(copy.deleteAccountUnfinished)).toBeTruthy();
  expect(await store.getItem(KEY)).toBe(uid);
  await confirm('secret1');
  await waitFor(() => expect(api.session?.anonymous).toBe(true));
  expect(erase).toHaveBeenCalledTimes(2);
});

test('opening the app with a deletion halfway asks for the password by itself', async () => {
  await setup({ store: memoryStore({ [KEY]: 'user-1' }) });
  expect(await screen.findByText(copy.deleteAccountUnfinished)).toBeTruthy();
});

test("the note of another account's deletion bothers nobody", async () => {
  await setup({ store: memoryStore({ [KEY]: 'someone-else' }) });
  await act(async () => {});
  expect(screen.queryByText(copy.deleteAccountTitle)).toBeNull();
});
