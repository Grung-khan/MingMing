// vendor-stub.mjs — the vendor facade is a browser bundle that cannot be
// imported in Node. Only the dead Capacitor namespace alias ("_") is used by
// settings-config.js, and only inside guards that never run.

const DEAD = () => {
  throw new Error("unavailable");
};

const capCore = {
  getPlatform: () => "web",
  isNativePlatform: () => false,
  isPluginAvailable: () => false,
  Plugins: {},
};

export const _ = {
  ...capCore,
  Capacitor: capCore,
  Filesystem: { readFile: DEAD, writeFile: DEAD, mkdir: DEAD, readdir: async () => [], stat: DEAD, deleteFile: DEAD },
  Directory: {},
  Encoding: {},
  registerPlugin: () => ({ name: "", config: undefined }),
};
