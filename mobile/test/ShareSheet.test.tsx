import { act, fireEvent, screen, waitFor } from '@testing-library/react-native';
import { BackHandler, View } from 'react-native';
import { ShareSheet } from '../src/components/ShareSheet';
import { en as copy } from '../src/i18n/strings';
import { chatIdFor, type ChatSummary } from '../src/social/chat';
import { ShareSheetProvider, useShareSheet } from '../src/social/ShareSheetProvider';
import { shareGame } from '../src/social/share';
import { useSaved } from '../src/saved/SavedProvider';
import { game, renderWithSettings as render } from './helpers';
import { OverlayProbe, overlayOpen } from './OverlayProbe';

const mockPush = jest.fn();
jest.mock('expo-router', () => ({ useRouter: () => ({ push: mockPush }) }));
jest.mock('../src/social/share', () => ({ shareGame: jest.fn().mockResolvedValue(undefined) }));

jest.mock('../src/auth/AuthProvider', () => ({ ...jest.requireActual('../src/auth/AuthProvider'), useReadySession: () => ({ uid: 'me', anonymous: false, verified: true }) }));
let mockChat: Record<string, any>;
jest.mock('../src/social/chatContext', () => ({ ...jest.requireActual('../src/social/chatContext'), useChat: () => mockChat }));

const IMG = 'https://shared.akamai.steamstatic.com/a.jpg';
const summary = (other: string): ChatSummary => ({
  id: chatIdFor('me', other), other, lastText: 'hi', lastKind: 'text', lastFrom: other, lastAt: 1, readAt: 1, seq: 0,
});
const names: Record<string, string> = { u1: 'ana', u2: 'bea', u3: 'cris', u4: 'dani', u5: 'eli', u6: 'fran' };

let opener: ReturnType<typeof useShareSheet>;
let savedApi: ReturnType<typeof useSaved>;
function Probe() { opener = useShareSheet(); savedApi = useSaved(); return null; }

async function setup(game: { appid: number; name: string; headerImage?: string; genres?: string[] } = { appid: 7, name: 'Hades', headerImage: IMG, genres: ['Action'] }) {
  await render(<ShareSheetProvider><Probe /><View><ShareSheet /></View></ShareSheetProvider>);
  await act(async () => { opener.open(game); });
}

beforeEach(() => {
  mockPush.mockReset();
  (shareGame as jest.Mock).mockClear();
  mockChat = {
    canChat: true,
    inbox: ['u1', 'u2', 'u3', 'u4', 'u5', 'u6'].map(summary),
    nameOf: (u: string) => names[u] ?? null,
    gone: () => false,
    sendGame: jest.fn().mockResolvedValue(true),
  };
});

test('with an account lists up to 5 recent conversations as @name', async () => {
  await setup();
  expect(screen.getByText(copy.shareSendTo)).toBeTruthy();
  expect(screen.getByText('@ana')).toBeTruthy();
  expect(screen.getByText('@eli')).toBeTruthy();
  expect(screen.queryByText('@fran')).toBeNull();
  expect(screen.getByText(copy.shareSearch)).toBeTruthy();
  expect(screen.getByText(copy.shareMore)).toBeTruthy();
});

test('tapping a conversation sends the game with its header image and genres, then toasts and closes', async () => {
  await setup();
  await fireEvent.press(screen.getByText('@bea'));
  expect(mockChat.sendGame).toHaveBeenCalledWith(chatIdFor('me', 'u2'), { appid: 7, name: 'Hades', image: IMG }, ['Action']);
  expect(await screen.findByText(copy.chatSentTo('bea'))).toBeTruthy();
  await waitFor(() => expect(screen.queryByText(copy.shareSendTo)).toBeNull());
});

test('a failed send keeps the sheet open and says so; the row is disabled while sending', async () => {
  let resolve!: (ok: boolean) => void;
  mockChat.sendGame = jest.fn(() => new Promise<boolean>((r) => { resolve = r; }));
  await setup();
  await fireEvent.press(screen.getByText('@ana'));
  await fireEvent.press(screen.getByText('@ana'));
  expect(mockChat.sendGame).toHaveBeenCalledTimes(1);
  await act(async () => { resolve(false); });
  expect(await screen.findByText(copy.chatSendFailed)).toBeTruthy();
  expect(screen.getByText(copy.shareSendTo)).toBeTruthy();
});

test('Search navigates to the new chat with the game and closes', async () => {
  await setup();
  await fireEvent.press(screen.getByText(copy.shareSearch));
  expect(mockPush).toHaveBeenCalledWith('/chats/new?game=7');
  await waitFor(() => expect(screen.queryByText(copy.shareMore)).toBeNull());
});

test('More options opens the system share sheet', async () => {
  await setup();
  await fireEvent.press(screen.getByText(copy.shareMore));
  expect(shareGame).toHaveBeenCalledWith({ appid: 7, name: 'Hades', headerImage: IMG, genres: ['Action'] }, 'en');
  await waitFor(() => expect(screen.queryByText(copy.shareSendTo)).toBeNull());
});

test('without an account only More options and the explanation show', async () => {
  mockChat.canChat = false;
  await setup();
  expect(screen.queryByText(copy.shareSendTo)).toBeNull();
  expect(screen.queryByText(copy.shareSearch)).toBeNull();
  expect(screen.getByText(copy.shareNeedsAccount)).toBeTruthy();
  expect(screen.getByText(copy.shareMore)).toBeTruthy();
});

test('a game without header image uses the saved one', async () => {
  await setup({ appid: 9, name: 'Off' });
  expect(screen.queryByText(copy.shareSendTo)).toBeNull();
  expect(screen.getByText(copy.shareMore)).toBeTruthy();
  await act(async () => { opener.close(); });
  await act(async () => { savedApi.save(game({ appid: 9, name: 'Off', headerImage: IMG })); });
  await act(async () => { opener.open({ appid: 9, name: 'Off' }); });
  await fireEvent.press(screen.getByText('@ana'));
  expect(mockChat.sendGame).toHaveBeenCalledWith(chatIdFor('me', 'u1'), { appid: 9, name: 'Off', image: IMG }, undefined);
});

test('the close button and Android back close it', async () => {
  await setup();
  await fireEvent.press(screen.getAllByLabelText(copy.close)[1]);
  await waitFor(() => expect(screen.queryByText(copy.shareMore)).toBeNull());
  const spy = jest.spyOn(BackHandler, 'addEventListener');
  await act(async () => { opener.open({ appid: 7, name: 'Hades', headerImage: IMG }); });
  expect(spy).toHaveBeenCalled();
  const handler = spy.mock.calls[0][1] as () => boolean;
  await act(async () => { expect(handler()).toBe(true); });
  await waitFor(() => expect(screen.queryByText(copy.shareMore)).toBeNull());
  spy.mockRestore();
});

test('an open sheet counts as an open overlay, and closing it releases it', async () => {
  await render(<ShareSheetProvider><OverlayProbe /><Probe /><View><ShareSheet /></View></ShareSheetProvider>);
  expect(overlayOpen()).toBe(false);
  await act(async () => { opener.open({ appid: 7, name: 'Hades' }); });
  expect(overlayOpen()).toBe(true);
  await act(async () => { opener.close(); });
  expect(overlayOpen()).toBe(false);
});
