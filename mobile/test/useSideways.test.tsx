import { act, renderHook } from '@testing-library/react-native';
import * as ExpoSensors from 'expo-sensors';
import { useSideways } from '../src/feed/useSideways';

const { emitAccelerometer, resetAccelerometer, accelerometerListeners, Accelerometer } = ExpoSensors as unknown as typeof import('../__mocks__/expo-sensors');

beforeEach(() => { resetAccelerometer(); jest.useFakeTimers(); });
afterEach(() => jest.useRealTimers());

test('reports sideways only after 500 ms over the threshold', async () => {
  const onChange = jest.fn();
  await renderHook(() => useSideways(true, onChange));
  expect(Accelerometer.setUpdateInterval).toHaveBeenCalledWith(100);
  await act(async () => { emitAccelerometer(0.9, 0.2); jest.advanceTimersByTime(499); });
  expect(onChange).not.toHaveBeenCalled();
  await act(async () => { emitAccelerometer(0.9, 0.2); jest.advanceTimersByTime(1); });
  expect(onChange).toHaveBeenCalledTimes(1);
  expect(onChange).toHaveBeenCalledWith('sideways');
  await act(async () => { emitAccelerometer(0.9, 0.2); jest.advanceTimersByTime(1000); });
  expect(onChange).toHaveBeenCalledTimes(1);
});

test('a short or slight tilt reports nothing', async () => {
  const onChange = jest.fn();
  await renderHook(() => useSideways(true, onChange));
  // Sideways for 300 ms, then back to a slanted position.
  await act(async () => { emitAccelerometer(0.9, 0.2); jest.advanceTimersByTime(300); });
  await act(async () => { emitAccelerometer(0.4, 0.6); jest.advanceTimersByTime(1000); });
  // Only a slight tilt: x below the threshold, or y above the sideways limit.
  await act(async () => { emitAccelerometer(0.6, 0.2); jest.advanceTimersByTime(2000); });
  await act(async () => { emitAccelerometer(0.9, 0.6); jest.advanceTimersByTime(2000); });
  expect(onChange).not.toHaveBeenCalled();
});

test('reports upright when y comes back', async () => {
  const onChange = jest.fn();
  await renderHook(() => useSideways(true, onChange));
  await act(async () => { emitAccelerometer(-0.9, 0); jest.advanceTimersByTime(500); });
  await act(async () => emitAccelerometer(0.1, -0.9));
  expect(onChange.mock.calls).toEqual([['sideways'], ['upright']]);
  await act(async () => emitAccelerometer(0, 0.9));
  expect(onChange).toHaveBeenCalledTimes(2);
});

test('stops listening when disabled', async () => {
  const onChange = jest.fn();
  const view = await renderHook((enabled: boolean) => useSideways(enabled, onChange), { initialProps: true });
  expect(accelerometerListeners.size).toBe(1);
  await act(async () => { emitAccelerometer(0.9, 0.1); jest.advanceTimersByTime(300); });
  await view.rerender(false);
  expect(accelerometerListeners.size).toBe(0);
  await act(async () => { jest.advanceTimersByTime(1000); });
  expect(onChange).not.toHaveBeenCalled();
});

test('the first upright reading after enabling is reported, even if nothing was sideways before', async () => {
  const onChange = jest.fn();
  const view = await renderHook((enabled: boolean) => useSideways(enabled, onChange), { initialProps: true });
  await act(async () => { emitAccelerometer(0.9, 0.1); jest.advanceTimersByTime(500); });
  await view.rerender(false);
  await view.rerender(true);
  await act(async () => emitAccelerometer(0, 0.98));
  await act(async () => emitAccelerometer(0, 0.98));
  expect(onChange.mock.calls).toEqual([['sideways'], ['upright']]);
});

test('sideways is reported again after re-enabling while the phone stays on its side', async () => {
  const onChange = jest.fn();
  const view = await renderHook((enabled: boolean) => useSideways(enabled, onChange), { initialProps: true });
  await act(async () => { emitAccelerometer(0.9, 0.1); jest.advanceTimersByTime(500); });
  await view.rerender(false);
  await view.rerender(true);
  await act(async () => { emitAccelerometer(0.9, 0.1); jest.advanceTimersByTime(500); });
  expect(onChange.mock.calls).toEqual([['sideways'], ['sideways']]);
});
