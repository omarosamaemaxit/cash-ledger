// A browser has no keychain. The app never keeps a session here: the server sets an HttpOnly
// cookie instead, which the page cannot read. These calls exist so the shared code can run.
const memory = new Map();
export async function getItemAsync(k) { return memory.has(k) ? memory.get(k) : null; }
export async function setItemAsync(k, v) { memory.set(k, v); }
export async function deleteItemAsync(k) { memory.delete(k); }
export function canUseBiometricAuthentication() { return false; }
