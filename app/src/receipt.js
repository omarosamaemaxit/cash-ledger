import * as Picker from 'expo-image-picker';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import { randomUUID } from 'expo-crypto';

// Takes a receipt photo from the camera or the library, shrinks it and returns it as JPEG
// base64 in the shape the ledger API accepts. Used both by the entry form and by an entry
// waiting on the phone, so a rejected entry can still get its photo replaced.
export async function pickReceipt(camera) {
  if (camera && !(await Picker.requestCameraPermissionsAsync()).granted) return { error: 'add.cameraPermission' };
  const options = { mediaTypes: ['images'], allowsEditing: false, quality: 0.9 };
  const result = camera ? await Picker.launchCameraAsync(options) : await Picker.launchImageLibraryAsync(options);
  if (result.canceled) return { canceled: true };
  const asset = result.assets[0];
  const context = ImageManipulator.manipulate(asset.uri);
  if (asset.width > 1600 || asset.height > 1600) context.resize(asset.width >= asset.height ? { width: 1600 } : { height: 1600 });
  const rendered = await context.renderAsync();
  const out = await rendered.saveAsync({ format: SaveFormat.JPEG, compress: 0.76, base64: true });
  if (!out.base64 || out.base64.length > 5592408) return { error: 'INVALID_IMAGE' };
  return { photo: { id: randomUUID(), uri: out.uri, base64: out.base64 } };
}
