import { Platform } from 'react-native';
import * as FileSystem from 'expo-file-system/legacy';
import * as Print from 'expo-print';
import * as Sharing from 'expo-sharing';

// Turns the statement page into a PDF on the phone and puts it in the system share sheet, which
// is how it reaches WhatsApp or anywhere else. The PDF is built on the device, so the statement
// can be shared with no network at all.
export async function shareStatementPdf({ html, filename }) {
  if (Platform.OS === 'web') {
    // The browser has no share sheet for a file we made here; printing is the honest equivalent.
    if (typeof window === 'undefined') return { delivered: false, reason: 'web' };
    const view = window.open('', '_blank');
    if (!view) return { delivered: false, reason: 'blocked' };
    view.document.write(html);
    view.document.close();
    view.focus();
    setTimeout(() => { try { view.print(); } catch {} }, 500);
    return { delivered: true, channel: 'print' };
  }
  const { uri } = await Print.printToFileAsync({ html });
  const directory = FileSystem.cacheDirectory || FileSystem.documentDirectory;
  const target = directory + filename;
  try { await FileSystem.deleteAsync(target, { idempotent: true }); } catch {}
  await FileSystem.moveAsync({ from: uri, to: target });
  if (await Sharing.isAvailableAsync()) {
    await Sharing.shareAsync(target, { mimeType: 'application/pdf', UTI: 'com.adobe.pdf', dialogTitle: filename });
    return { delivered: true, channel: 'share', uri: target };
  }
  return { delivered: false, reason: 'sharing-unavailable', uri: target };
}
