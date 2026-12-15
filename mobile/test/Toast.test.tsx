import { act, fireEvent, screen } from '@testing-library/react-native';
import { Keyboard, Pressable, StyleSheet, Text } from 'react-native';
import { ToastProvider, useToast } from '../src/components/Toast';
import { NetworkProvider } from '../src/net/NetworkProvider';
import { renderWithSettings as render } from './helpers';

function Trigger({ onAction }: { onAction?: () => void }) {
  const toast = useToast();
  return (
    <>
      <Pressable onPress={() => toast.show('first')}><Text>one</Text></Pressable>
      <Pressable onPress={() => toast.show('second', onAction ? { label: 'Act', onPress: onAction } : undefined)}><Text>two</Text></Pressable>
    </>
  );
}

beforeEach(() => jest.useFakeTimers());
afterEach(() => jest.useRealTimers());
const wait = (ms: number) => act(async () => { jest.advanceTimersByTime(ms); });

test('a new toast replaces the current one; it hides after 4000 ms', async () => {
  await render(<ToastProvider><Trigger /></ToastProvider>);
  await fireEvent.press(screen.getByText('one'));
  expect(screen.getByText('first')).toBeTruthy();
  await wait(3000);
  await fireEvent.press(screen.getByText('two'));
  expect(screen.queryByText('first')).toBeNull();
  expect(screen.getByText('second')).toBeTruthy();
  // The replaced toast's timer does not cut the new one short.
  await wait(3999);
  expect(screen.getByText('second')).toBeTruthy();
  await wait(1);
  expect(screen.queryByText('second')).toBeNull();
});

test('the action runs and dismisses the toast', async () => {
  const onAction = jest.fn();
  await render(<ToastProvider><Trigger onAction={onAction} /></ToastProvider>);
  await fireEvent.press(screen.getByText('two'));
  await fireEvent.press(screen.getByText('Act'));
  expect(onAction).toHaveBeenCalledTimes(1);
  expect(screen.queryByText('second')).toBeNull();
});

test('no toast is shown above the offline screen', async () => {
  let cb: ((s: { isConnected: boolean; isInternetReachable: boolean }) => void) | null = null;
  const source = { subscribe: (fn: typeof cb) => { cb = fn; return () => {}; }, refresh: async () => {} };
  await render(<NetworkProvider source={source as never}><ToastProvider><Trigger /></ToastProvider></NetworkProvider>);
  await fireEvent.press(screen.getByText('one'));
  expect(screen.getByText('first')).toBeTruthy();
  await act(async () => { cb?.({ isConnected: false, isInternetReachable: false }); });
  expect(screen.queryByText('first')).toBeNull();
});

test('the toast rises above the keyboard while it is up', async () => {
  type Fn = (e: { endCoordinates: { height: number } }) => void;
  const listeners: Record<string, Fn[]> = {};
  const emit = (name: string, height: number) => (listeners[name] ?? []).forEach((fn) => fn({ endCoordinates: { height } }));
  const spy = jest.spyOn(Keyboard, 'addListener').mockImplementation(((name: string, fn: Fn) => {
    (listeners[name] ??= []).push(fn);
    return { remove: () => {} };
  }) as unknown as typeof Keyboard.addListener);
  try {
    await render(<ToastProvider><Trigger /></ToastProvider>);
    await fireEvent.press(screen.getByText('one'));
    const bottom = () => StyleSheet.flatten(screen.getByTestId('toast-wrap').props.style).bottom;
    expect(bottom()).toBe(16);
    // The test platform is iOS, where the keyboard events arrive before it moves.
    await act(async () => { emit('keyboardWillShow', 300); });
    expect(bottom()).toBe(316);
    await act(async () => { emit('keyboardWillHide', 0); });
    expect(bottom()).toBe(16);
  } finally {
    spy.mockRestore();
  }
});
