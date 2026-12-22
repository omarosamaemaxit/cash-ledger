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
    name: 'Cash Ledger', slug: 'cash-ledger-mobile', version: '2.10.1', orientation: 'default',
    // The widget's + opens the entry screen straight away; this scheme is what carries it.
    scheme: 'cashledger',
    owner: 'omarosamaemaxit',
    userInterfaceStyle: 'automatic', backgroundColor: '#F5F7F5', assetBundlePatterns: ['**/*'],
    icon: './assets/icon.png',
    android: { package: 'com.omar.cashledger.mobile', versionCode: 26, adaptiveIcon: { foregroundImage: './assets/foreground.png', backgroundColor: '#094507' }, blockedPermissions: ['android.permission.RECORD_AUDIO'] },
    ios: { bundleIdentifier: 'com.omar.cashledger.mobile', supportsTablet: true, infoPlist: { NSAppTransportSecurity: { NSAllowsLocalNetworking: privateHttp } } },
    androidStatusBar: { backgroundColor: '#073205', barStyle: 'light-content' },
    web: { bundler: 'metro' },
    plugins: [
      withResizeable,
      ['expo-build-properties', { android: { usesCleartextTraffic: privateHttp } }],
      ['expo-image-picker', { photosPermission: 'السماح باختيار صورة الإيصال.', cameraPermission: 'السماح بتصوير الإيصال.', microphonePermission: false }],
      ['expo-secure-store', { faceIDPermission:'السماح بفتح جلسة الخزنة ببصمة الوجه على هذا الجهاز.' }],
      // The home-screen widget. A four-cell-wide row: today's money in and out, and a + that
      // opens the entry screen. Android redraws it every half hour so the date rolls over.
      ['react-native-android-widget', {
        widgets: [{
          name: 'TodayWidget',
          label: 'Cash Ledger',
          description: 'داخل وخارج النهاردة، وزرار إضافة حركة.',
          minWidth: '250dp', minHeight: '70dp',
          previewImage: './assets/widget-preview.png',
          targetCellWidth: 4, targetCellHeight: 1,
          maxResizeWidth: '500dp', maxResizeHeight: '220dp',
          resizeMode: 'horizontal|vertical',
          updatePeriodMillis: 1800000,
        }],
      }],
    ],
    extra: { supportsRTL: true, eas: { projectId: '1249dcc1-469a-4688-b124-8d1380bbe952' } },
  },
};
