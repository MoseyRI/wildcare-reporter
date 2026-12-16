// Supabase session storage in the iOS Keychain / Android Keystore.
// SecureStore values should stay under ~2 KB, and a session can be larger,
// so long values are split into numbered chunks.
import * as SecureStore from 'expo-secure-store';

const CHUNK = 1800;
const opts: SecureStore.SecureStoreOptions = {
  keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY,
};

const safeKey = (key: string) => key.replace(/[^A-Za-z0-9._-]/g, '_');

export const secureStorage = {
  async getItem(key: string): Promise<string | null> {
    const k = safeKey(key);
    const count = await SecureStore.getItemAsync(`${k}.n`, opts);
    if (count == null) return null;
    const n = Number(count);
    if (!Number.isInteger(n) || n < 0 || n > 64) return null;
    let out = '';
    for (let i = 0; i < n; i++) {
      const part = await SecureStore.getItemAsync(`${k}.${i}`, opts);
      if (part == null) return null;
      out += part;
    }
    return out;
  },
  async setItem(key: string, value: string): Promise<void> {
    const k = safeKey(key);
    await this.removeItem(key);
    const parts = Math.ceil(value.length / CHUNK);
    for (let i = 0; i < parts; i++) {
      await SecureStore.setItemAsync(`${k}.${i}`, value.slice(i * CHUNK, (i + 1) * CHUNK), opts);
    }
    await SecureStore.setItemAsync(`${k}.n`, String(parts), opts);
  },
  async removeItem(key: string): Promise<void> {
    const k = safeKey(key);
    const count = Number((await SecureStore.getItemAsync(`${k}.n`, opts)) ?? '0');
    await SecureStore.deleteItemAsync(`${k}.n`, opts);
    for (let i = 0; i < (Number.isInteger(count) ? Math.min(count, 64) : 0); i++) {
      await SecureStore.deleteItemAsync(`${k}.${i}`, opts);
    }
  },
};
