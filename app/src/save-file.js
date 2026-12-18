import { Platform } from 'react-native';
import * as FileSystem from 'expo-file-system/legacy';
import * as Sharing from 'expo-sharing';

// Puts the workbook in front of the system's own save/share sheet so the file lands in the
// user's storage, not in the app's sandbox.
export async function saveWorkbook({ base64, filename, mime }) {
  if (Platform.OS === 'web') {
    if (typeof document === 'undefined') return { delivered: false, reason: 'web' };
    const binary = atob(base64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    const url = URL.createObjectURL(new Blob([bytes], { type: mime }));
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
    return { delivered: true, channel: 'download' };
  }
  const directory = FileSystem.cacheDirectory || FileSystem.documentDirectory;
  const uri = directory + filename;
  await FileSystem.writeAsStringAsync(uri, base64, { encoding: FileSystem.EncodingType.Base64 });
  if (await Sharing.isAvailableAsync()) {
    await Sharing.shareAsync(uri, { mimeType: mime, dialogTitle: filename, UTI: 'org.openxmlformats.spreadsheetml.sheet' });
    return { delivered: true, channel: 'share', uri };
  }
  return { delivered: false, reason: 'sharing-unavailable', uri };
}
