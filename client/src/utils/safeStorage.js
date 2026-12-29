const memoryLocal = new Map();
const memorySession = new Map();

function makeSafeStorage(storageType, fallbackMap) {
  const getNative = () => {
    try {
      return typeof window !== 'undefined' ? window[storageType] : null;
    } catch {
      return null;
    }
  };

  return {
    getItem(key) {
      try {
        const storage = getNative();
        if (storage) return storage.getItem(key);
      } catch {
        // Storage access denied (e.g. mobile private browsing / strict cookie settings)
      }
      return fallbackMap.has(key) ? fallbackMap.get(key) : null;
    },
    setItem(key, value) {
      const str = String(value);
      fallbackMap.set(key, str);
      try {
        const storage = getNative();
        if (storage) storage.setItem(key, str);
      } catch {
        // Ignore storage quota / security errors and keep in-memory fallback
      }
    },
    removeItem(key) {
      fallbackMap.delete(key);
      try {
        const storage = getNative();
        if (storage) storage.removeItem(key);
      } catch {
        // Ignore storage access errors
      }
    },
  };
}

export const safeLocalStorage = makeSafeStorage('localStorage', memoryLocal);
export const safeSessionStorage = makeSafeStorage('sessionStorage', memorySession);
