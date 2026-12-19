// Choosing a picture in a browser: the file input is the picker. The picture comes back as a data
// URL with its real pixel size, which is the shape the app already works with on the phone.
function readAsDataURL(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });
}
function choose({ accept, capture }) {
  return new Promise(resolve => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = accept;
    if (capture) input.setAttribute('capture', 'environment');
    input.style.position = 'fixed';
    input.style.left = '-10000px';
    document.body.appendChild(input);
    let settled = false;
    const finish = value => { if (settled) return; settled = true; input.remove(); resolve(value); };
    input.addEventListener('change', async () => {
      const file = input.files && input.files[0];
      if (!file) return finish({ canceled: true, assets: [] });
      try {
        const uri = await readAsDataURL(file);
        const size = await new Promise((ok, no) => {
          const image = new Image();
          image.onload = () => ok({ width: image.naturalWidth, height: image.naturalHeight });
          image.onerror = no;
          image.src = uri;
        });
        finish({ canceled: false, assets: [{ uri, width: size.width, height: size.height, fileName: file.name, mimeType: file.type, fileSize: file.size }] });
      } catch { finish({ canceled: true, assets: [] }); }
    });
    // A dismissed dialog fires no event in most browsers, so the page stops waiting shortly after
    // it comes back to the front. The person can simply pick again.
    window.addEventListener('focus', () => setTimeout(() => { if (!input.files || input.files.length === 0) finish({ canceled: true, assets: [] }); }, 1200), { once: true });
    input.click();
  });
}
export const requestCameraPermissionsAsync = async () => ({ granted: true });
export const launchCameraAsync = () => choose({ accept: 'image/*', capture: true });
export const launchImageLibraryAsync = () => choose({ accept: 'image/*' });
