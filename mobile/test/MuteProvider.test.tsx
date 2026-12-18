import { renderHook } from '@testing-library/react-native';
import { Platform } from 'react-native';
import type { ReactNode } from 'react';
import { MuteProvider, useMute } from '../src/feed/MuteProvider';

const wrapper = ({ children }: { children: ReactNode }) => <MuteProvider>{children}</MuteProvider>;
const original = Platform.OS;
afterEach(() => { Platform.OS = original; });

test('starts with sound on native', async () => {
  Platform.OS = 'ios';
  const { result } = await renderHook(() => useMute(), { wrapper });
  expect(result.current.muted).toBe(false);
});

test('starts muted on web', async () => {
  Platform.OS = 'web';
  const { result } = await renderHook(() => useMute(), { wrapper });
  expect(result.current.muted).toBe(true);
});
