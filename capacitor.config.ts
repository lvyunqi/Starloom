import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.lvyunqi.starloom',
  appName: '星茧',
  webDir: 'dist/web',
  backgroundColor: '#070b16',
  android: { allowMixedContent: false, backgroundColor: '#070b16' },
  plugins: { StatusBar: { style: 'DARK', backgroundColor: '#070b16' } },
};
export default config;
