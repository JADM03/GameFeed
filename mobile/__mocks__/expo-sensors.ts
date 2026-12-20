// Jest mock for expo-sensors (picked up automatically because it sits next to node_modules).
// Tests drive the accelerometer with emitAccelerometer() and inspect setUpdateInterval / the listeners.
type Reading = { x: number; y: number; z: number };
type Listener = (reading: Reading) => void;

export const accelerometerListeners = new Set<Listener>();

export const Accelerometer = {
  setUpdateInterval: jest.fn((_ms: number) => {}),
  addListener: jest.fn((listener: Listener) => {
    accelerometerListeners.add(listener);
    return { remove: () => { accelerometerListeners.delete(listener); } };
  }),
};

/** Tilts the fake device: every registered listener hears the reading. */
export function emitAccelerometer(x: number, y: number, z = 0) {
  accelerometerListeners.forEach((fn) => fn({ x, y, z }));
}

export function resetAccelerometer() {
  accelerometerListeners.clear();
  Accelerometer.setUpdateInterval.mockClear();
  Accelerometer.addListener.mockClear();
}
