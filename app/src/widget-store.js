import { Platform } from 'react-native';
import * as FileSystem from 'expo-file-system/legacy';

// One small file beside the cached ledger. The widget renders in a short-lived headless task
// with no session and no network, so the app leaves the numbers it needs here instead.
const ROOT = (FileSystem.documentDirectory || FileSystem.cacheDirectory || '') + 'cash-ledger/';
export const WIDGET_FILE = ROOT + 'widget.json';

export async function writeWidgetSnapshot(snapshot) {
  if (Platform.OS !== 'android' || !FileSystem.documentDirectory) return false;
  try {
    const info = await FileSystem.getInfoAsync(ROOT);
    if (!info.exists) await FileSystem.makeDirectoryAsync(ROOT, { intermediates: true });
    await FileSystem.writeAsStringAsync(WIDGET_FILE, JSON.stringify(snapshot));
    return true;
  } catch { return false; }
}

export async function readWidgetSnapshot() {
  try {
    const info = await FileSystem.getInfoAsync(WIDGET_FILE);
    if (!info.exists) return null;
    const raw = await FileSystem.readAsStringAsync(WIDGET_FILE);
    return JSON.parse(raw);
  } catch { return null; }
}
