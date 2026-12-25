import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.kingdomoflight.game',
  appName: 'Kingdom of Light',
  webDir: 'dist',
  server: {
    androidScheme: 'https'
  },
  plugins: {
    CapacitorUpdater: {
      autoUpdate: false,
      resetWhenUpdate: true,
      autoDeleteFailed: true,
      autoDeletePrevious: true,
      appReadyTimeout: 10000,
      httpsOnly: true,
      statsUrl: ''
    }
  }
};

export default config;
