import { getLocales } from 'expo-localization';
import { Stack, useRouter } from 'expo-router';
import { renderRouter, screen } from 'expo-router/testing-library';
import { fireEvent, render } from '@testing-library/react-native';
import { Pressable, Text } from 'react-native';
import { ErrorBoundary, RootErrorBoundary } from '../src/components/ScreenError';
import { en, es } from '../src/i18n/strings';
import { SettingsProvider } from '../src/settings/SettingsProvider';
import { enSettings, memoryStore } from './helpers';

jest.mock('expo-localization', () => ({ ...jest.requireActual('expo-localization'), getLocales: jest.fn(() => [{ languageCode: 'en', regionCode: 'US', languageTag: 'en-US' }]) }));

// The app has no Node types; these two are all this file needs.
const { readdirSync, readFileSync } = require('fs') as {
  readdirSync(dir: string, opts: { recursive: true; encoding: 'utf8' }): string[];
  readFileSync(file: string, encoding: 'utf8'): string;
};
declare const __dirname: string;
let broken = true;
function Broken() {
  if (broken) throw new Error('boom');
  return <Text>works again</Text>;
}
function Home() {
  const router = useRouter();
  return <Pressable onPress={() => router.push('/broken')}><Text>home</Text></Pressable>;
}
const store = memoryStore();
const Layout = () => <SettingsProvider initial={enSettings} store={store}><Stack screenOptions={{ headerShown: false }} /></SettingsProvider>;
const mount = (initialUrl: string) => renderRouter({ _layout: Layout, index: { default: Home, ErrorBoundary }, broken: { default: Broken, ErrorBoundary } }, { initialUrl });

beforeEach(() => { broken = true; jest.spyOn(console, 'error').mockImplementation(() => {}); });
afterEach(() => { jest.restoreAllMocks(); });

test('a page that fails says so without technical details, and Retry brings it back', async () => {
  await mount('/broken');
  expect(await screen.findByText(en.crashTitle)).toBeTruthy();
  expect(screen.queryByText(/boom/)).toBeNull();
  broken = false;
  await fireEvent.press(screen.getByText(en.retry));
  expect(await screen.findByText('works again')).toBeTruthy();
});

test('Go to the start leaves the page that fails', async () => {
  await mount('/');
  await fireEvent.press(await screen.findByText('home'));
  await fireEvent.press(await screen.findByText(en.goHome));
  expect(await screen.findByText('home')).toBeTruthy();
  expect(screen.queryByText(en.crashTitle)).toBeNull();
});

test('the start page only offers Retry', async () => {
  await renderRouter({ _layout: Layout, index: { default: Broken, ErrorBoundary } }, { initialUrl: '/' });
  expect(await screen.findByText(en.retry)).toBeTruthy();
  expect(screen.queryByText(en.goHome)).toBeNull();
});

test('the whole-app one needs no provider and speaks the language of the device', async () => {
  (getLocales as jest.Mock).mockReturnValue([{ languageCode: 'es', regionCode: 'ES', languageTag: 'es-ES' }]);
  const retry = jest.fn(async () => {});
  await render(<RootErrorBoundary error={new Error('boom')} retry={retry} />);
  expect(screen.getByText(es.crashTitle)).toBeTruthy();
  await fireEvent.press(screen.getByText(es.retry));
  expect(retry).toHaveBeenCalledTimes(1);
});

test('every page has it', () => {
  const root = `${__dirname}/../app`;
  const files = readdirSync(root, { recursive: true, encoding: 'utf8' }).filter((f: string) => f.endsWith('.tsx'));
  expect(files.length).toBeGreaterThan(10);
  const missing = files.filter((f: string) => !/export \{ (RootErrorBoundary as )?ErrorBoundary \} from/.test(readFileSync(`${root}/${f}`, 'utf8')));
  expect(missing).toEqual([]);
});
