const expo = require('eslint-config-expo/flat');

// These rules prepare the code for React Compiler, which the app does not use: they reject refs that mirror the
// latest props and Reanimated's shared values, both used on purpose here.
const compilerRules = ['refs', 'set-state-in-effect', 'purity', 'immutability', 'preserve-manual-memoization', 'globals'];

module.exports = [
  ...expo,
  { ignores: ['node_modules/**', '.expo/**', 'dist/**', 'android/**', 'ios/**'] },
  { rules: Object.fromEntries(compilerRules.map((name) => [`react-hooks/${name}`, 'off'])) },
  {
    // Native modules are loaded on first use, so the app starts (and the tests run) without them.
    files: ['**/*.{ts,tsx}'],
    rules: {
      '@typescript-eslint/no-require-imports': 'off',
      '@typescript-eslint/array-type': 'off',
    },
  },
  {
    // Tests build wrappers inline and import after jest.mock.
    files: ['test/**'],
    rules: {
      'react/display-name': 'off',
      'react/no-children-prop': 'off',
      'react-hooks/rules-of-hooks': 'off',
      'import/first': 'off',
      'import/no-duplicates': 'off',
    },
  },
];
