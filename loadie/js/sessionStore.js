/** Loadie session persistence. Clear all removes every loadie.* key. */

export const STORE_KEY = "loadie.v1.session";
export const STORE_PREFIX = "loadie.";

export function clearPersistedSession(storage) {
  if (!storage) return [];
  const keys = [];
  for (let i = 0; i < storage.length; i++) {
    const key = storage.key(i);
    if (key) keys.push(key);
  }
  const removed = [];
  for (const key of keys) {
    if (key.startsWith(STORE_PREFIX)) {
      storage.removeItem(key);
      removed.push(key);
    }
  }
  return removed;
}
