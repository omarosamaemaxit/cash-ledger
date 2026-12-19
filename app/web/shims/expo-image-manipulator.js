// The phone shrinks a receipt before uploading it. A browser does the same on a canvas, so a photo
// leaves the page at the same size it would leave the phone.
export const SaveFormat = { JPEG: 'jpeg', PNG: 'png' };
function load(uri) {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error('IMAGE_UNREADABLE'));
    image.src = uri;
  });
}
export const ImageManipulator = {
  manipulate(uri) {
    const resize = { width: 0, height: 0 };
    const context = {
      resize(size) { resize.width = size.width || 0; resize.height = size.height || 0; return context; },
      async renderAsync() {
        return {
          async saveAsync({ format = 'jpeg', compress = 0.8, base64 = false } = {}) {
            const image = await load(uri);
            const scale = resize.width ? resize.width / image.naturalWidth : resize.height ? resize.height / image.naturalHeight : 1;
            const factor = Math.min(scale, 1);
            const width = Math.max(1, Math.round(image.naturalWidth * factor));
            const height = Math.max(1, Math.round(image.naturalHeight * factor));
            const canvas = document.createElement('canvas');
            canvas.width = width; canvas.height = height;
            canvas.getContext('2d').drawImage(image, 0, 0, width, height);
            const data = canvas.toDataURL(format === 'png' ? 'image/png' : 'image/jpeg', compress);
            return { uri: data, width, height, base64: base64 ? data.slice(data.indexOf(',') + 1) : undefined };
          },
        };
      },
    };
    return context;
  },
};
