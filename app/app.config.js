const privateHttp = process.env.EXPO_PUBLIC_ALLOW_INSECURE_HTTP === 'true';
module.exports = {
  expo: {
    name: 'حركة أموال الشركة', slug: 'cash-ledger-mobile', version: '1.1.1', orientation: 'portrait',
    owner: 'omarosamaemaxit',
    userInterfaceStyle: 'dark', backgroundColor: '#F5F7F5', assetBundlePatterns: ['**/*'],
    icon: './assets/icon.png',
    android: { package: 'com.omar.cashledger.mobile', versionCode: 3, adaptiveIcon: { foregroundImage: './assets/foreground.png', backgroundColor: '#101b18' }, blockedPermissions: ['android.permission.RECORD_AUDIO'] },
    ios: { bundleIdentifier: 'com.omar.cashledger.mobile', supportsTablet: true, infoPlist: { NSAppTransportSecurity: { NSAllowsLocalNetworking: privateHttp } } },
    androidStatusBar: { backgroundColor: '#07522C', barStyle: 'light-content' },
    web: { bundler: 'metro' },
    plugins: [
      ['expo-build-properties', { android: { usesCleartextTraffic: privateHttp } }],
      ['expo-image-picker', { photosPermission: 'السماح باختيار صورة الإيصال.', cameraPermission: 'السماح بتصوير الإيصال.', microphonePermission: false }],
      ['expo-secure-store', { faceIDPermission:'السماح بفتح جلسة الخزنة ببصمة الوجه على هذا الجهاز.' }],
    ],
    extra: { supportsRTL: true, eas: { projectId: '1249dcc1-469a-4688-b124-8d1380bbe952' } },
  },
};
