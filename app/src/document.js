// Choosing a PDF from the phone, and handing it to the API the way the ledger takes it: base64,
// with the size checked here first so a 40 MB scan never starts an upload that will be refused.
import { Platform } from 'react-native';
import * as DocumentPicker from 'expo-document-picker';
import * as FileSystem from 'expo-file-system/legacy';

// The same ceiling the server enforces. An invoice or a contract is far below it; a scanned book
// is not, and the ledger is not the place for one.
export const MAX_DOCUMENT = 10_485_760;

export async function pickDocument() {
  let result;
  try {
    result = await DocumentPicker.getDocumentAsync({ type: 'application/pdf', copyToCacheDirectory: true, multiple: false });
  } catch {
    return { error: 'doc.pickFailed' };
  }
  if (result.canceled) return { canceled: true };
  const asset = result.assets?.[0];
  if (!asset?.uri) return { error: 'doc.pickFailed' };
  if (asset.size && asset.size > MAX_DOCUMENT) return { error: 'doc.tooLarge' };
  // The browser hands the bytes back with the file it picked; the phone reads them off disk.
  let base64 = asset.base64 || '';
  if (!base64) {
    if (Platform.OS === 'web') return { error: 'doc.pickFailed' };
    try {
      base64 = await FileSystem.readAsStringAsync(asset.uri, { encoding: 'base64' });
    } catch {
      return { error: 'doc.pickFailed' };
    }
  }
  // Four base64 characters carry three bytes; the header says PDF or it is not one.
  if (!base64 || base64.length > Math.ceil(MAX_DOCUMENT / 3) * 4 + 4) return { error: 'doc.tooLarge' };
  if (base64.slice(0, 5) !== 'JVBER') return { error: 'doc.notPdf' };
  return { document: { name: (asset.name || 'document.pdf').slice(0, 120), size: asset.size || 0, base64 } };
}
