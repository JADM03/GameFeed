// Jest mock for expo-screen-orientation (picked up automatically because it sits next to node_modules).
// Tests drive rotation with emitOrientation() and inspect lockAsync / unlockAsync / the listeners.
export enum Orientation {
  UNKNOWN = 0,
  PORTRAIT_UP = 1,
  PORTRAIT_DOWN = 2,
  LANDSCAPE_LEFT = 3,
  LANDSCAPE_RIGHT = 4,
}

export enum OrientationLock {
  DEFAULT = 0,
  ALL = 1,
  PORTRAIT = 2,
  PORTRAIT_UP = 3,
  PORTRAIT_DOWN = 4,
  LANDSCAPE = 5,
  LANDSCAPE_LEFT = 6,
  LANDSCAPE_RIGHT = 7,
  OTHER = 8,
  UNKNOWN = 9,
}

type Listener = (event: { orientationInfo: { orientation: Orientation }; orientationLock: OrientationLock }) => void;

export const listeners = new Set<Listener>();
export const lockAsync = jest.fn(async (_lock: OrientationLock) => {});
export const unlockAsync = jest.fn(async () => {});
export const addOrientationChangeListener = jest.fn((listener: Listener) => {
  listeners.add(listener);
  return { remove: () => { listeners.delete(listener); } };
});
export const removeOrientationChangeListener = jest.fn((subscription: { remove(): void }) => subscription.remove());

/** Rotates the fake device: every registered listener hears it. */
export function emitOrientation(orientation: Orientation) {
  listeners.forEach((fn) => fn({ orientationInfo: { orientation }, orientationLock: OrientationLock.DEFAULT }));
}

export function resetOrientation() {
  listeners.clear();
  lockAsync.mockClear();
  unlockAsync.mockClear();
  addOrientationChangeListener.mockClear();
  removeOrientationChangeListener.mockClear();
}
