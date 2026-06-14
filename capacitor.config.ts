import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.mediamanager.app',
  appName: 'Media Manager',
  webDir: 'dist',
  server: {
    androidScheme: 'https',
  },
  plugins: {
    Media: {
      androidGalleryMode: true,
    },
  },
};

export default config;
