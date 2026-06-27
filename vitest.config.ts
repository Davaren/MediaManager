import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';

const root = path.dirname(fileURLToPath(import.meta.url));
const shim = (name: string) => path.resolve(root, `src/shims/${name}.js`);

export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: [
      { find: '@shared', replacement: path.resolve(root, 'src/shared') },
      { find: '@shell', replacement: path.resolve(root, 'src/shell') },
      { find: '@kernel', replacement: path.resolve(root, 'src/kernel') },
      { find: '@modules', replacement: path.resolve(root, 'src/modules') },
      {
        find: 'react-native-screens',
        replacement: shim('react-native-screens'),
      },
      {
        find: 'react-native/Libraries/Types/CodegenTypes',
        replacement: shim('CodegenTypes'),
      },
      {
        find: 'react-native/Libraries/Utilities/codegenNativeComponent',
        replacement: shim('codegenNativeComponent'),
      },
      {
        find: 'react-native/Libraries/Pressability/PressabilityDebug',
        replacement: shim('PressabilityDebug'),
      },
      {
        find: 'react-native/Libraries/Renderer/shims/ReactNativeViewConfigRegistry',
        replacement: shim('ReactNativeViewConfigRegistry'),
      },
      {
        find: 'react-native/Libraries/Renderer/shims/ReactFabric',
        replacement: shim('ReactFabric'),
      },
      {
        find:
          'react-native/Libraries/ReactNative/ReactFabricPublicInstance/ReactFabricPublicInstance',
        replacement: shim('ReactFabricPublicInstance'),
      },
      { find: /^react-native$/, replacement: 'react-native-web' },
    ],
    extensions: ['.web.tsx', '.web.ts', '.tsx', '.ts', '.web.js', '.js', '.json'],
  },
  define: {
    global: 'globalThis',
    __DEV__: JSON.stringify(true),
  },
  test: {
    environment: 'jsdom',
    include: ['src/**/*.test.{ts,tsx}'],
    exclude: [
      '**/node_modules/**',
      // node:test suites — run via `tsx --test` in npm test
      'src/shared/aiProviders.test.ts',
      'src/shared/assistantProviderStatus.test.ts',
      'src/shared/autoAssignPresets.test.ts',
      'src/shared/embeddedAssistant.test.ts',
    ],
  },
});
