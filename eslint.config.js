import js from '@eslint/js';
import importPlugin from 'eslint-plugin-import';
import jsxA11y from 'eslint-plugin-jsx-a11y';
import reactHooks from 'eslint-plugin-react-hooks';
import globals from 'globals';
import tseslint from 'typescript-eslint';

const MODULE_NAMES = [
  'library',
  'people',
  'phone',
  'editor',
  'tools',
  'assistant',
  'settings',
];

/** Cross-module import zones — error level for all feature modules. */
const crossModuleZones = MODULE_NAMES.flatMap((targetMod) =>
  MODULE_NAMES.filter((fromMod) => fromMod !== targetMod).map((fromMod) => ({
    target: `./src/modules/${targetMod}`,
    from: `./src/modules/${fromMod}`,
    except: [`./src/modules/${fromMod}/index.ts`],
    message: `Import from @modules/${fromMod} public API only`,
  })),
);
export default tseslint.config(
  {
    ignores: ['dist/**', 'dist-electron/**', 'dist-server/**', 'node_modules/**'],
  },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  reactHooks.configs.flat.recommended,
  jsxA11y.flatConfigs.recommended,
  {
    files: ['**/*.{ts,tsx}'],
    languageOptions: {
      ecmaVersion: 'latest',
      sourceType: 'module',
      globals: {
        ...globals.browser,
        ...globals.node,
      },
      parserOptions: {
        ecmaFeatures: { jsx: true },
      },
    },
  },
  {
    files: ['src/**/*.{ts,tsx}'],
    plugins: { import: importPlugin },
    settings: {
      'import/resolver': {
        node: {
          extensions: ['.js', '.jsx', '.ts', '.tsx'],
        },
      },
    },
    rules: {
      'import/no-restricted-paths': [
        'error',
        {
          zones: [
            { target: './src/shared', from: './src/modules', message: 'shared must not import modules' },
            { target: './src/shared', from: './src/shell', message: 'shared must not import shell' },
            { target: './src/kernel', from: './src/modules', message: 'kernel must not import modules' },
            ...crossModuleZones,
          ],
        },
      ],
    },
  },
);
