// Choosing a PDF in a browser. The bytes are read here so the upload is the same one the phone
// makes: base64 in the request body, with the size checked before anything is sent.
function readAsBase64(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => { const text = String(reader.result || ''); resolve(text.slice(text.indexOf(',') + 1)); };
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });
}
export function getDocumentAsync({ type = 'application/pdf' } = {}) {
  return new Promise(resolve => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = type;
    input.style.position = 'fixed';
    input.style.left = '-10000px';
    document.body.appendChild(input);
    let settled = false;
    const finish = value => { if (settled) return; settled = true; input.remove(); resolve(value); };
    input.addEventListener('change', async () => {
      const file = input.files && input.files[0];
      if (!file) return finish({ canceled: true, assets: [] });
      try {
        const base64 = await readAsBase64(file);
        finish({ canceled: false, assets: [{ uri: URL.createObjectURL(file), name: file.name, size: file.size, mimeType: file.type, base64 }] });
      } catch { finish({ canceled: true, assets: [] }); }
    });
    // A dismissed dialog fires no event; the page stops waiting once it is back in front with no
    // file chosen. A file that was chosen is never mistaken for a cancel.
    window.addEventListener('focus', () => setTimeout(() => { if (!input.files || input.files.length === 0) finish({ canceled: true, assets: [] }); }, 1200), { once: true });
    input.click();
  });
}
