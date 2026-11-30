// Capacitor-era platform stubs.
//
// Capacitor was fully removed (Tauri is the only build target). App modules
// still import capacitor-aliased names from vendor.js inside dead guards that
// check `isNativePlatform()`, which always returns false here — the stubs are
// never invoked by app code. They exist only so ESM named imports resolve
// without shipping any @capacitor/* package.
"use strict";

const DEAD = () => {
  throw new Error("Capacitor platform is unavailable (removed; Tauri-only)");
};

export const capCore = {
  getPlatform: () => "web",
  isNativePlatform: () => false,
  isPluginAvailable: () => false,
  Plugins: {},
};

export const capNamespace = {
  ...capCore,
  Capacitor: capCore,
  Filesystem: {
    readFile: DEAD,
    writeFile: DEAD,
    mkdir: DEAD,
    rmdir: DEAD,
    readdir: async () => [],
    stat: DEAD,
    deleteFile: DEAD,
    getUri: DEAD,
  },
  Directory: {},
  Encoding: {},
  registerPlugin: () => ({ name: "", config: undefined }),
};

export const capFilesystem = {
  Filesystem: {
    readFile: DEAD,
    writeFile: DEAD,
    mkdir: DEAD,
    rmdir: DEAD,
    readdir: async () => [],
    stat: DEAD,
    deleteFile: DEAD,
    getUri: DEAD,
  },
  Directory: {},
  Encoding: {},
};

export const capRegisterPlugin = (name, opts) => ({ name, config: opts });

export class capSQLiteConnection {
  constructor() {}
  createConnection() {
    throw new Error("Capacitor SQLite is unavailable (removed; Tauri-only)");
  }
}

export const capCapacitorSQLite = {
  addDatabase: () => {},
  removeDatabase: () => {},
  checkConnectionsConsistency: () => {},
};

const plugin = () => capCore;
export const capDevice = plugin();
export const capFirebaseAuth = plugin();
export const capHaptics = plugin();
export const capApp = plugin();
export const capKeyboard = plugin();
export const capStatusBar = plugin();

export const capNotificationType = Object.freeze({
  Success: "SUCCESS",
  Warning: "WARNING",
  Error: "ERROR",
});

export const capHapticsWeight = Object.freeze({
  Heavy: "HEAVY",
  Medium: "MEDIUM",
  Light: "LIGHT",
});

export const cachedCapacitorEnums = [];
for (let i = 0; i < 14; i++) cachedCapacitorEnums.push(`sqlite-enum-${i}`);