import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

const root = path.dirname(fileURLToPath(import.meta.url));
const machineHostname = os.hostname();
const shim = (name: string) => path.resolve(root, `src/shims/${name}.js`);

export default defineConfig({
  plugins: [react()],
  base: './',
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
  optimizeDeps: {
    exclude: [
      '@huggingface/transformers',
      'onnxruntime-web',
      'react-native-gesture-handler',
      'react-native-safe-area-context',
    ],
    include: [
      'react',
      'react-dom',
      'react-dom/client',
      'react/jsx-dev-runtime',
      'react-native-web',
      'use-latest-callback',
      'use-sync-external-store',
      'use-sync-external-store/with-selector',
    ],
  },
  define: {
    global: 'globalThis',
    __DEV__: JSON.stringify(process.env.NODE_ENV !== 'production'),
  },
  server: {
    host: process.env.VITE_DEV_HOST ?? '0.0.0.0',
    port: 2958,
    strictPort: true,
    // Required when base is relative — otherwise Vite dev module URLs break in Electron.
    origin: 'http://127.0.0.1:2958',
    // davaren.com: public tunnel; .local + hostname: iPhone/LAN access via Bonjour or PC name.
    allowedHosts: [
      'localhost',
      '127.0.0.1',
      '.local',
      machineHostname,
      machineHostname.toLowerCase(),
    ],
    proxy: {
      '/api': {
        target: 'http://127.0.0.1:8787',
        changeOrigin: true,
      },
    },
  },
  build: {
    outDir: 'dist',
    chunkSizeWarningLimit: 600,
    rolldownOptions: {
      output: {
        codeSplitting: {
          groups: [
            { name: 'editor', test: /src[\\/]modules[\\/]editor[\\/]/, priority: 40 },
            { name: 'phone', test: /src[\\/]modules[\\/]phone[\\/]/, priority: 40 },
            {
              name: 'route-library',
              test: /src[\\/]modules[\\/]library[\\/]/,
              priority: 35,
            },
            {
              name: 'route-people',
              test: /src[\\/]navigation[\\/]screens[\\/]PeopleScreen/,
              priority: 35,
            },
            {
              name: 'route-settings',
              test: /src[\\/]modules[\\/]settings[\\/]/,
              priority: 35,
            },
            {
              name: 'react-navigation',
              test: /node_modules[\\/]@react-navigation[\\/]/,
              priority: 30,
            },
            {
              name: 'react-native-web',
              test: /node_modules[\\/](react-native-web|react-native-gesture-handler|react-native-safe-area-context|react-native-screens)[\\/]/,
              priority: 30,
            },
            { name: 'navigation', test: /src[\\/]navigation[\\/]/, priority: 20 },
          ],
        },
      },
    },
  },
});
