// Builds the browser version of the app: the same components, on react-native-web, in one file the
// ledger's own server can hand out. Run from app/: `npm run build:web`.
import { build } from 'esbuild';
import { copyFile, mkdir, readFile, stat } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const shim = name => join(here, 'shims', name);
const dist = join(here, 'dist');

await mkdir(dist, { recursive: true });
await build({
  entryPoints: [join(here, 'entry.jsx')],
  outfile: join(dist, 'bundle.js'),
  bundle: true, format: 'iife', target: ['es2020'], minify: true, legalComments: 'none',
  jsx: 'automatic', loader: { '.js': 'jsx' }, logLevel: 'warning',
  define: { 'process.env.NODE_ENV': '"production"' },
  // The phone's native modules, replaced by the browser's own way of doing the same thing.
  alias: {
    'react-native': 'react-native-web',
    'expo-secure-store': shim('expo-secure-store.js'),
    'expo-crypto': shim('expo-crypto.js'),
    'expo-status-bar': shim('expo-status-bar.js'),
    'react-native-safe-area-context': shim('react-native-safe-area-context.js'),
    'react-native-android-widget': shim('react-native-android-widget.js'),
    'expo-file-system/legacy': shim('expo-file-system.js'),
    'expo-print': shim('expo-print.js'),
    'expo-sharing': shim('expo-sharing.js'),
    'expo-image-picker': shim('expo-image-picker.js'),
    'expo-image-manipulator': shim('expo-image-manipulator.js'),
    'expo-document-picker': shim('expo-document-picker.js'),
  },
});
await copyFile(join(here, 'index.html'), join(dist, 'index.html'));

const bytes = await readFile(join(dist, 'bundle.js'));
const info = await stat(join(dist, 'bundle.js'));
console.log(JSON.stringify({
  bundle: 'app/web/dist/bundle.js',
  bytes: info.size,
  sha256: createHash('sha256').update(bytes).digest('hex'),
}));
