import { renderHook, waitFor, act } from '@testing-library/react-native';
import type { ReactNode } from 'react';
import { SettingsProvider, useSettings } from '../src/settings/SettingsProvider';
import { fetchStoreDetails, type StoreDetails } from '../src/steam/storeApi';
import { useStoreDetails } from '../src/steam/useStoreDetails';

jest.mock('../src/steam/storeApi', () => ({ ...jest.requireActual('../src/steam/storeApi'), fetchStoreDetails: jest.fn() }));
const fetchMock = fetchStoreDetails as jest.Mock;

const details = (description: string): StoreDetails => ({ description, screenshots: [], developers: [], publishers: [], price: null, currency: null });
const wrapper = ({ children }: { children: ReactNode }) => <SettingsProvider>{children}</SettingsProvider>;

beforeEach(() => fetchMock.mockReset());

test('loads, then ready with details', async () => {
  let resolve!: (d: StoreDetails) => void;
  fetchMock.mockImplementation(() => new Promise((r) => { resolve = r; }));
  const { result } = await renderHook(() => useStoreDetails(5), { wrapper });
  expect(result.current).toEqual({ status: 'loading', details: null });
  await act(async () => { resolve(details('hello')); });
  await waitFor(() => expect(result.current.status).toBe('ready'));
  expect(result.current.details?.description).toBe('hello');
  expect(fetchMock.mock.calls[0][0]).toBe(5);
});

test('failed when the fetch gives null', async () => {
  fetchMock.mockResolvedValue(null);
  const { result } = await renderHook(() => useStoreDetails(5), { wrapper });
  await waitFor(() => expect(result.current.status).toBe('failed'));
  expect(result.current.details).toBeNull();
});

test('refetches when the language changes and ignores the stale answer', async () => {
  let resolveOld!: (d: StoreDetails | null) => void;
  fetchMock.mockImplementationOnce(() => new Promise((r) => { resolveOld = r; })).mockResolvedValueOnce(details('nuevo'));
  const { result } = await renderHook(() => ({ d: useStoreDetails(5), s: useSettings() }), { wrapper });
  await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
  const firstLang = fetchMock.mock.calls[0][2];
  await act(async () => { result.current.s.setLanguage(firstLang === 'english' ? 'es' : 'en'); });
  await waitFor(() => expect(result.current.d.details?.description).toBe('nuevo'));
  expect(fetchMock).toHaveBeenCalledTimes(2);
  expect(fetchMock.mock.calls[1][2]).not.toBe(firstLang);
  await act(async () => { resolveOld(details('viejo')); });
  expect(result.current.d.details?.description).toBe('nuevo');
});

test('failed when the fetch rejects', async () => {
  fetchMock.mockRejectedValue(new Error('boom'));
  const { result } = await renderHook(() => useStoreDetails(5), { wrapper });
  await waitFor(() => expect(result.current.status).toBe('failed'));
});

test('unmounting aborts the request and ignores its answer', async () => {
  let resolve!: (d: StoreDetails) => void;
  fetchMock.mockImplementation(() => new Promise((r) => { resolve = r; }));
  const { result, unmount } = await renderHook(() => useStoreDetails(5), { wrapper });
  await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
  const signal = fetchMock.mock.calls[0][3].signal as AbortSignal;
  expect(signal.aborted).toBe(false);
  await unmount();
  expect(signal.aborted).toBe(true);
  await act(async () => { resolve(details('late')); });
  expect(result.current).toEqual({ status: 'loading', details: null });
});
