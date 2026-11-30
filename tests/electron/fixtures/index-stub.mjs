// index-stub.mjs — the app barrel cannot be imported in Node. The image
// interceptor only needs the logger and the resource manager from it.

export const logger = {
  debug: () => {},
  info: () => {},
  warn: (...a) => console.warn("[stub]", ...a),
  error: (...a) => console.error("[stub]", ...a),
  action: () => {},
  performance: () => {},
};

export const unifiedResourceManager = {
  // The Tauri app never has these in IndexedDB - the content DBs live on
  // disk - so the interceptor always falls through to the file path.
  getResourceFile: async () => null,
  getResourceFiles: async () => [],
};
