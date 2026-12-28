import { defineConfig } from 'vitest/config';

export default defineConfig({
  // deletion.test.ts runs code of the app, whose tsconfig extends Expo's: that one is not installed here (nor in CI).
  oxc: { tsconfig: false },
});
