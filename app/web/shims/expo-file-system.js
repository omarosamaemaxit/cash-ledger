// The browser has no app documents directory. The queue and the cache already use localStorage
// there, so these are the calls nothing reaches.
export const documentDirectory = null;
export const cacheDirectory = null;
export const EncodingType = { Base64: 'base64' };
const memory = new Map();
export const getInfoAsync = async p => ({ exists: memory.has(p) });
export const makeDirectoryAsync = async () => {};
export const readAsStringAsync = async p => { if (!memory.has(p)) throw new Error('ENOENT'); return memory.get(p); };
export const writeAsStringAsync = async (p, v) => { memory.set(p, v); };
export const deleteAsync = async p => { memory.delete(p); };
export const moveAsync = async () => {};
export const readDirectoryAsync = async () => [...memory.keys()];
