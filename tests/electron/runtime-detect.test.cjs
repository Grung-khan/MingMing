// runtime-detect.test.cjs — runtime-bridge.js is the one place that decides
// which runtime we are in; platform.js re-exports the same three predicates.
const test = require("node:test");
const assert = require("node:assert");
const path = require("node:path");
const { pathToFileURL } = require("node:url");

const ASSETS = path.join(process.cwd(), "public", "assets");

function installGlobals() {
    globalThis.location = { origin: "test://app", protocol: "http:", hostname: "localhost", port: "80", pathname: "/" };
    globalThis.localStorage = { length: 0, key: () => null, getItem: () => null, setItem: () => {}, removeItem: () => {} };
    globalThis.document = { addEventListener: () => {}, visibilityState: "visible", body: null, getElementById: () => null, querySelectorAll: () => [] };
}

async function loadModules() {
    installGlobals();
    const stamp = `?t=${Math.random()}`;
    const bridge = await import(pathToFileURL(path.join(ASSETS, "runtime-bridge.js")).href + stamp);
    const platform = await import(pathToFileURL(path.join(ASSETS, "platform.js")).href + stamp);
    return { bridge, platform };
}

function setWindow(value) {
    if (value === undefined) delete globalThis.window;
    else globalThis.window = value;
}

function assertDetects(modules, expected) {
    for (const [name, mod] of Object.entries(modules)) {
        assert.equal(mod.isTauri(), expected.tauri, `${name}.isTauri`);
        assert.equal(mod.isElectron(), expected.electron, `${name}.isElectron`);
        assert.equal(mod.isNativeRuntime(), expected.native, `${name}.isNativeRuntime`);
    }
}

test("a Tauri window is native and not Electron", async () => {
    const modules = await loadModules();
    setWindow({ __TAURI__: {} });
    assertDetects(modules, { tauri: true, electron: false, native: true });
});

test("an Electron window is native and not Tauri", async () => {
    const modules = await loadModules();
    setWindow({ electronAPI: { isElectron: true } });
    assertDetects(modules, { tauri: false, electron: true, native: true });
});

test("a plain browser window is neither", async () => {
    const modules = await loadModules();
    setWindow({});
    assertDetects(modules, { tauri: false, electron: false, native: false });
});

test("no window at all is neither", async () => {
    const modules = await loadModules();
    setWindow(undefined);
    assertDetects(modules, { tauri: false, electron: false, native: false });
});

test("platform.js re-exports the bridge predicates instead of defining them", () => {
    const fs = require("node:fs");
    const src = fs.readFileSync(path.join(ASSETS, "platform.js"), "utf8");
    assert.match(src, /import \{ isTauri, isElectron, isNativeRuntime \} from "\.\/runtime-bridge\.js"/);
    assert.equal((src.match(/function (isTauri|isElectron|isNativeRuntime)\(/g) || []).length, 0, "no local runtime predicates may remain");
});
