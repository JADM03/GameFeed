import { fireEvent, render, screen } from '@testing-library/react-native';
import * as Localization from 'expo-localization';
import { Pressable, Text } from 'react-native';
import { CatalogDataProvider, useCatalog } from '../src/data/CatalogDataProvider';
import { SettingsProvider, useCopy, useSettings } from '../src/settings/SettingsProvider';
import { catalog, enSettings, fakeFetch, memoryStore, pricesEs, pricesUs } from './helpers';
import type { RegionPrices } from '@shared/catalog';

afterEach(() => jest.restoreAllMocks());

const pricesMx: RegionPrices = { ...pricesUs, region: 'mx', currency: 'MXN' };

function Catalog() {
  const state = useCatalog();
  return <Text>{state.status === 'ready' ? state.data.prices.currency : state.status}</Text>;
}
function App() {
  const { settings, setRegion } = useSettings();
  return (
    <CatalogDataProvider region={settings.region} deps={{ fetchFn, store: memoryStore() }}>
      <Pressable onPress={() => setRegion('mx')}><Text>pick-mx</Text></Pressable>
      <Catalog />
    </CatalogDataProvider>
  );
}
let urls: string[] = [];
let fetchFn: typeof fetch;
beforeEach(() => {
  urls = [];
  const routes = fakeFetch({ '/catalog.json': catalog, '/prices/es.json': pricesEs, '/prices/us.json': pricesUs, '/prices/mx.json': pricesMx });
  fetchFn = ((input: Parameters<typeof fetch>[0], init?: RequestInit) => { urls.push(String(input)); return routes(input, init); }) as typeof fetch;
});

test('a phone in Spain with an English (US) locale loads Spanish prices', async () => {
  jest.spyOn(Localization, 'getCalendars').mockReturnValue([
    { calendar: null, uses24hourClock: true, firstWeekday: 1, timeZone: 'Europe/Madrid' },
  ]);
  jest.spyOn(Localization, 'getLocales').mockReturnValue([{ ...Localization.getLocales()[0], regionCode: 'US', languageCode: 'en' }]);
  await render(<SettingsProvider store={memoryStore()}><App /></SettingsProvider>);
  expect(await screen.findByText('EUR')).toBeTruthy();
  expect(urls).toContainEqual(expect.stringMatching(/\/prices\/es\.json$/));
  expect(urls.some((u) => u.endsWith('/prices/us.json'))).toBe(false);
});

test('setRegion persists, marks it chosen and changes the catalog prices region', async () => {
  const store = memoryStore();
  await render(<SettingsProvider store={store} initial={enSettings}><App /></SettingsProvider>);
  expect(await screen.findByText('USD')).toBeTruthy();
  await fireEvent.press(screen.getByText('pick-mx'));
  expect(await screen.findByText('MXN')).toBeTruthy();
  expect(urls).toContainEqual(expect.stringMatching(/\/prices\/mx\.json$/));
  expect(JSON.parse((await store.getItem('settings:v1'))!)).toEqual({ version: 1, region: 'mx', language: 'en', regionChosen: true, languageChosen: false, rotateToFullscreen: true, hideOffensive: true });
});

test('a stored chosen region is used from the first render and never replaced by the detected one', async () => {
  jest.spyOn(Localization, 'getCalendars').mockReturnValue([
    { calendar: null, uses24hourClock: true, firstWeekday: 1, timeZone: 'Europe/Madrid' },
  ]);
  const store = memoryStore({ 'settings:v1': JSON.stringify({ version: 1, region: 'mx', language: 'en', regionChosen: true }) });
  await render(<SettingsProvider store={store}><App /></SettingsProvider>);
  expect(await screen.findByText('MXN')).toBeTruthy();
  expect(urls.some((u) => u.endsWith('/prices/es.json'))).toBe(false);
  expect(JSON.parse((await store.getItem('settings:v1'))!).region).toBe('mx');
});

test('nothing is saved until the user changes a setting', async () => {
  const store = memoryStore();
  const setItem = jest.spyOn(store, 'setItem');
  await render(<SettingsProvider store={store} initial={enSettings}><Text>child</Text></SettingsProvider>);
  expect(await screen.findByText('child')).toBeTruthy();
  expect(setItem).not.toHaveBeenCalled();
});

function Retry() {
  const copy = useCopy();
  const { setLanguage } = useSettings();
  return <Pressable onPress={() => setLanguage('es')}><Text>{copy.retry}</Text></Pressable>;
}

test('setLanguage switches useCopy() and is persisted', async () => {
  const store = memoryStore();
  await render(<SettingsProvider store={store} initial={enSettings}><Retry /></SettingsProvider>);
  await fireEvent.press(await screen.findByText('Retry'));
  expect(screen.getByText('Reintentar')).toBeTruthy();
  expect(JSON.parse((await store.getItem('settings:v1'))!)).toMatchObject({ language: 'es', languageChosen: true });
});

describe('settings in the user document', () => {
  const { AuthProvider } = require('../src/auth/AuthProvider') as typeof import('../src/auth/AuthProvider');
  const { fakeAuthService, fakeSettingsRemote } = require('./helpers') as typeof import('./helpers');
  const { act } = require('@testing-library/react-native') as typeof import('@testing-library/react-native');
  const settle = () => act(async () => { for (let i = 0; i < 10; i += 1) await Promise.resolve(); });

  function Probe() {
    const { settings, setLanguage, setRegion, setRotateToFullscreen } = useSettings();
    return (
      <>
        <Pressable onPress={() => setRotateToFullscreen(false)}><Text>rotate-off</Text></Pressable>
        <Pressable onPress={() => setLanguage('es')}><Text>to-es</Text></Pressable>
        <Pressable onPress={() => setRegion('mx')}><Text>to-mx</Text></Pressable>
        <Text>{`state-${settings.region}-${settings.language}`}</Text>
      </>
    );
  }
  const tree = (auth: ReturnType<typeof fakeAuthService>, remote: ReturnType<typeof fakeSettingsRemote>, store = memoryStore()) => (
    <AuthProvider service={auth}>
      <SettingsProvider initial={enSettings} store={store} remote={remote}><Probe /></SettingsProvider>
    </AuthProvider>
  );

  test('reads users/{uid} before writing: a cloud region chosen by hand replaces the detected one and nothing is written', async () => {
    const remote = fakeSettingsRemote({ 'anon-1': { region: 'mx', regionChosen: true, language: 'en', languageChosen: false } });
    await render(tree(fakeAuthService(), remote));
    await settle();
    expect(remote.loads).toEqual(['anon-1']);
    expect(screen.getByText('state-mx-en')).toBeTruthy();
    expect(remote.saved).toEqual([]);
  });

  test('writes the detected values on sign-in when the cloud has none', async () => {
    const remote = fakeSettingsRemote();
    await render(tree(fakeAuthService(), remote));
    await settle();
    expect(remote.saved).toEqual([{ uid: 'anon-1', settings: { region: 'us', language: 'en', regionChosen: false, languageChosen: false } }]);
  });

  test('setLanguage marks it as chosen and writes it with languageChosen true', async () => {
    const remote = fakeSettingsRemote({ 'anon-1': { region: 'us', language: 'en', regionChosen: false, languageChosen: false } });
    await render(tree(fakeAuthService(), remote));
    await settle();
    await fireEvent.press(screen.getByText('to-es'));
    await settle();
    expect(remote.saved).toEqual([{ uid: 'anon-1', settings: { region: 'us', language: 'es', regionChosen: false, languageChosen: true } }]);
  });

  test('setRegion writes all four fields', async () => {
    const remote = fakeSettingsRemote({ 'anon-1': { region: 'us', language: 'en', regionChosen: false, languageChosen: false } });
    await render(tree(fakeAuthService(), remote));
    await settle();
    await fireEvent.press(screen.getByText('to-mx'));
    await settle();
    expect(remote.saved).toEqual([{ uid: 'anon-1', settings: { region: 'mx', language: 'en', regionChosen: true, languageChosen: false } }]);
  });

  test('a failed load writes nothing and keeps local settings', async () => {
    const remote = fakeSettingsRemote({}, { failLoad: true });
    await render(tree(fakeAuthService(), remote));
    await settle();
    expect(screen.getByText('state-us-en')).toBeTruthy();
    expect(remote.saved).toEqual([]);
  });

  test('setRotateToFullscreen saves locally without a remote write', async () => {
    const remote = fakeSettingsRemote({ 'anon-1': { region: 'us', language: 'en', regionChosen: false, languageChosen: false } });
    const store = memoryStore();
    await render(tree(fakeAuthService(), remote, store));
    await settle();
    await fireEvent.press(screen.getByText('rotate-off'));
    await settle();
    expect(JSON.parse((await store.getItem('settings:v1'))!).rotateToFullscreen).toBe(false);
    expect(remote.saved).toEqual([]);
  });

  test('a cloud reconcile keeps the local rotateToFullscreen', async () => {
    const remote = fakeSettingsRemote({ 'anon-1': { region: 'mx', regionChosen: true, language: 'en', languageChosen: false } });
    const store = memoryStore({ 'settings:v1': JSON.stringify({ version: 1, region: 'us', language: 'en', regionChosen: false, languageChosen: false, rotateToFullscreen: false }) });
    await render(tree(fakeAuthService(), remote, store));
    await settle();
    expect(screen.getByText('state-mx-en')).toBeTruthy();
    expect(JSON.parse((await store.getItem('settings:v1'))!).rotateToFullscreen).toBe(false);
  });

  test('a failed save is ignored', async () => {
    const remote = fakeSettingsRemote({}, { failSave: true });
    await render(tree(fakeAuthService(), remote));
    await settle();
    await fireEvent.press(screen.getByText('to-es'));
    await settle();
    expect(screen.getByText('state-us-es')).toBeTruthy();
  });

  test('nothing is read or written without a session', async () => {
    const remote = fakeSettingsRemote();
    await render(tree(fakeAuthService({ failAnonymous: 'network' }), remote));
    await settle();
    await fireEvent.press(screen.getByText('to-es'));
    await settle();
    expect(remote.loads).toEqual([]);
    expect(remote.saved).toEqual([]);
  });
});
