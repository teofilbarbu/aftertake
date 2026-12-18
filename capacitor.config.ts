import type { CapacitorConfig } from '@capacitor/cli';

// Development overrides must be explicit; release builds load the bundled web app.
const devServer = process.env.CAPACITOR_SERVER_URL;
const allowHttp = process.env.CAPACITOR_ALLOW_HTTP === 'true';
if (devServer && !/^https?:\/\//.test(devServer)) {
  throw new Error('CAPACITOR_SERVER_URL must be a valid HTTP or HTTPS URL.');
}
if (devServer?.startsWith('http:') && !allowHttp) {
  throw new Error('Set CAPACITOR_ALLOW_HTTP=true to use a local HTTP server for development.');
}

const config: CapacitorConfig = {
  appId: 'ro.aftertake.app',
  appName: 'Aftertake',
  webDir: 'dist',
  backgroundColor: '#101410',
  loggingBehavior: 'debug',
  server: {
    ...(devServer ? { url: devServer } : {}),
    cleartext: allowHttp,
  },
  android: { allowMixedContent: allowHttp },
};

export default config;
