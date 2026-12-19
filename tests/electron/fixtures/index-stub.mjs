// index-stub.mjs - the app barrel cannot be imported in Node, so the parts a
// test actually needs are stubbed here and served through a resolve hook
// (see module-hook.mjs / image-protocol-hook.mjs).
//
// Keep this minimal: only the exports a consumer imports. A test declares the
// mapping with MM_TEST_STUBS, so an unlisted import still fails loudly.

export const logger = {
  debug: () => {},
  info: () => {},
  warn: () => {},
  error: () => {},
  action: () => {},
  performance: () => {},
};

export const unifiedResourceManager = {
  // The Tauri app never has these in IndexedDB - the content DBs live on
  // disk - so the interceptor always falls through to the file path.
  getResourceFile: async () => null,
  getResourceFiles: async () => [],
};

// --- browser-backed helpers ------------------------------------------------

function storage() {
  return globalThis.localStorage;
}

// The real helper routes user-data groups through userDataRepository and
// falls back to localStorage. In Node there is no repository, so this is the
// plain localStorage path with the same swallows-errors contract.
export const safeLocalStorage = {
  getItem(key, fallback = null) {
    try {
      const value = storage()?.getItem(key);
      return value != null ? value : fallback;
    } catch {
      return fallback;
    }
  },
  setItem(key, value) {
    try {
      storage()?.setItem(key, value);
      return true;
    } catch {
      return false;
    }
  },
  removeItem(key) {
    try {
      storage()?.removeItem(key);
      return true;
    } catch {
      return false;
    }
  },
  getJSON(key, fallback = null) {
    try {
      const raw = this.getItem(key);
      return raw ? JSON.parse(raw) : fallback;
    } catch {
      return fallback;
    }
  },
  setJSON(key, value) {
    return this.setItem(key, JSON.stringify(value));
  },
  entriesWithPrefix(prefix) {
    try {
      const store = storage();
      if (!store) return {};
      const out = {};
      for (let i = 0; i < store.length; i += 1) {
        const key = store.key(i);
        if (key && key.startsWith(prefix)) out[key.slice(prefix.length)] = store.getItem(key);
      }
      return out;
    } catch {
      return {};
    }
  },
};

export function getUserId() {
  return safeLocalStorage.getItem('MM_user_id') ?? safeLocalStorage.getItem('mm_user_id') ?? null;
}
