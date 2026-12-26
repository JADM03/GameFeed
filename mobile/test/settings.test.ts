import { SUPPORTED_REGIONS } from '@shared/regions';
import { defaultSettings, loadSettings, reconcileSettings, REGION_INFO, saveSettings, type Settings } from '../src/settings/settings';
import { memoryStore } from './helpers';

test('defaultSettings uses detection', () => {
  expect(defaultSettings({ timeZone: 'Europe/Madrid', regionCode: 'US', languageCode: 'en' }))
    .toEqual({ version: 1, region: 'es', language: 'en', regionChosen: false, languageChosen: false, rotateToFullscreen: true, hideOffensive: true });
});

test('defaults to rotating', () => {
  expect(defaultSettings({}).rotateToFullscreen).toBe(true);
});

test('loadSettings keeps a stored false and defaults a missing value to true', async () => {
  const fb = defaultSettings({});
  const base = { version: 1, region: 'us', language: 'en', regionChosen: true, languageChosen: true };
  expect((await loadSettings(memoryStore({ 'settings:v1': JSON.stringify({ ...base, rotateToFullscreen: false }) }), fb)).rotateToFullscreen).toBe(false);
  expect((await loadSettings(memoryStore({ 'settings:v1': JSON.stringify(base) }), fb)).rotateToFullscreen).toBe(true);
  expect((await loadSettings(memoryStore({ 'settings:v1': JSON.stringify({ ...base, rotateToFullscreen: 'no' }) }), fb)).rotateToFullscreen).toBe(true);
});

test('loadSettings: invalid region or language falls back', async () => {
  const fb = defaultSettings({});
  expect(await loadSettings(memoryStore({ 'settings:v1': JSON.stringify({ version: 1, region: 'zz', language: 'en', regionChosen: true }) }), fb)).toEqual(fb);
  expect(await loadSettings(memoryStore({ 'settings:v1': JSON.stringify({ version: 1, region: 'us', language: 'fr', regionChosen: true }) }), fb)).toEqual(fb);
  expect(await loadSettings(memoryStore({ 'settings:v1': 'not json' }), fb)).toEqual(fb);
  expect(await loadSettings(memoryStore(), fb)).toEqual(fb);
});

test('a detected (not chosen) region follows the device on next start', async () => {
  const store = memoryStore({ 'settings:v1': JSON.stringify({ version: 1, region: 'us', language: 'en', regionChosen: false }) });
  expect((await loadSettings(store, defaultSettings({ timeZone: 'Europe/Madrid' }))).region).toBe('es');
});

test('a chosen region wins over detection and survives a save/load round trip', async () => {
  const store = memoryStore();
  await saveSettings(store, { version: 1, region: 'mx', language: 'es', regionChosen: true, languageChosen: true, rotateToFullscreen: true, hideOffensive: true });
  expect(await loadSettings(store, defaultSettings({ timeZone: 'Europe/Madrid' })))
    .toEqual({ version: 1, region: 'mx', language: 'es', regionChosen: true, languageChosen: true, rotateToFullscreen: true, hideOffensive: true });
});

test('every supported region has a name in both languages and a currency', () => {
  for (const r of SUPPORTED_REGIONS) {
    expect(REGION_INFO[r].name.en).not.toBe('');
    expect(REGION_INFO[r].name.es).not.toBe('');
    expect(REGION_INFO[r].currency).toMatch(/^[A-Z]{3}$/);
  }
});

const local = (o: Partial<Settings> = {}): Settings => ({ version: 1, region: 'es', language: 'es', regionChosen: false, languageChosen: false, rotateToFullscreen: true, hideOffensive: true, ...o });

test('cloud choice wins over detected values', () => {
  const r = reconcileSettings(local(), { region: 'mx', regionChosen: true, language: 'en', languageChosen: true });
  expect(r.next).toMatchObject({ region: 'mx', regionChosen: true, language: 'en', languageChosen: true });
  expect(r.push).toBeNull();
});

test('a hand-picked local value wins and is pushed', () => {
  const r = reconcileSettings(local({ region: 'us', regionChosen: true }), { region: 'mx', regionChosen: true });
  expect(r.next.region).toBe('us');
  expect(r.push).toMatchObject({ region: 'us', regionChosen: true });
});

test('detected values are only written when the cloud has none', () => {
  expect(reconcileSettings(local(), null).push).toEqual({ region: 'es', language: 'es', regionChosen: false, languageChosen: false });
  expect(reconcileSettings(local(), { region: 'mx', language: 'en', regionChosen: false, languageChosen: false }).push).toBeNull();
});

test('stored settings without languageChosen load as not chosen and keep following the device', async () => {
  const store = memoryStore({ 'settings:v1': JSON.stringify({ version: 1, region: 'es', language: 'es', regionChosen: false }) });
  const s = await loadSettings(store, local({ language: 'en' }));
  expect(s).toMatchObject({ language: 'en', languageChosen: false });
});

test('a hand-picked language survives a device change', async () => {
  const store = memoryStore({ 'settings:v1': JSON.stringify({ version: 1, region: 'es', language: 'es', regionChosen: false, languageChosen: true }) });
  expect((await loadSettings(store, local({ language: 'en' }))).language).toBe('es');
});

test('reconcileSettings never pushes rotateToFullscreen and keeps the local value', () => {
  const r = reconcileSettings(local({ rotateToFullscreen: false }), null);
  expect(r.push).not.toBeNull();
  expect(r.push).not.toHaveProperty('rotateToFullscreen');
  expect(r.next.rotateToFullscreen).toBe(false);
});

test('offensive words start covered, and the choice stays on the device', async () => {
  const fb = defaultSettings({});
  expect(fb.hideOffensive).toBe(true);
  const stored = (over: object) => loadSettings(memoryStore({ 'settings:v1': JSON.stringify({ version: 1, region: 'us', language: 'en', regionChosen: true, ...over }) }), fb);
  expect((await stored({})).hideOffensive).toBe(true);
  expect((await stored({ hideOffensive: false })).hideOffensive).toBe(false);
  const r = reconcileSettings(local({ hideOffensive: false }), null);
  expect(r.next.hideOffensive).toBe(false);
  expect(r.push).not.toHaveProperty('hideOffensive');
});
