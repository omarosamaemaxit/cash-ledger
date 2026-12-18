import { Platform } from 'react-native';
import * as Store from 'expo-secure-store';

// The server address the person accepted. It survives restarts and is cleared only when they change it.
const KEY = 'cashLedger.server.v1';
const web = Platform.OS === 'web';

export async function readServer() {
  try {
    if (web) return typeof localStorage === 'undefined' ? null : localStorage.getItem(KEY);
    return await Store.getItemAsync(KEY);
  } catch { return null; }
}
export async function writeServer(url) {
  try {
    if (web) { if (typeof localStorage !== 'undefined') localStorage.setItem(KEY, url); return; }
    await Store.setItemAsync(KEY, url);
  } catch {}
}
export async function clearServer() {
  try {
    if (web) { if (typeof localStorage !== 'undefined') localStorage.removeItem(KEY); return; }
    await Store.deleteItemAsync(KEY);
  } catch {}
}
