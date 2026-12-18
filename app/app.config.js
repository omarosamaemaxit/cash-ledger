const { withAndroidManifest } = require('@expo/config-plugins');
// The app enforces https for public addresses at runtime and allows http only for private ones,
// so Android must be willing to carry a cleartext connection when the person typed a LAN address.
const privateHttp = true;

// Tablets and split-screen: let Android resize the window instead of letterboxing it.
const withResizeable = config => withAndroidManifest(config, cfg => {
  const app = cfg.modResults.manifest.application?.[0];
  if (app) app.$['android:resizeableActivity'] = 'true';
  return cfg;
});
module.exports = {
  expo: {
    name: 'حركة أموال الشركة', slug: 'cash-ledger-mobile', version: '1.9.0', orientation: 'default',
    owner: 'omarosamaemaxit',
    userInterfaceStyle: 'automatic', backgroundColor: '#F5F7F5', assetBundlePatterns: ['**/*'],
    icon: './assets/icon.png',
    android: { package: 'com.omar.cashledger.mobile', versionCode: 13, adaptiveIcon: { foregroundImage: './assets/foreground.png', backgroundColor: '#101b18' }, blockedPermissions: ['android.permission.RECORD_AUDIO'] },
    ios: { bundleIdentifier: 'com.omar.cashledger.mobile', supportsTablet: true, infoPlist: { NSAppTransportSecurity: { NSAllowsLocalNetworking: privateHttp } } },
    androidStatusBar: { backgroundColor: '#073205', barStyle: 'light-content' },
    web: { bundler: 'metro' },
    plugins: [
      withResizeable,
      ['expo-build-properties', { android: { usesCleartextTraffic: privateHttp } }],
      ['expo-image-picker', { photosPermission: 'السماح باختيار صورة الإيصال.', cameraPermission: 'السماح بتصوير الإيصال.', microphonePermission: false }],
      ['expo-secure-store', { faceIDPermission:'السماح بفتح جلسة الخزنة ببصمة الوجه على هذا الجهاز.' }],
    ],
    extra: { supportsRTL: true, eas: { projectId: '1249dcc1-469a-4688-b124-8d1380bbe952' } },
  },
};
