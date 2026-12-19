// resolve-db-id.test.cjs — the one helper that turns a database path into a id.
// settings-config.js and session-services.js must agree on it, so the helper
// lives in session-services.js and settings-config imports it.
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

async function loadResolveDbId() {
    installGlobals();
    const url = pathToFileURL(path.join(ASSETS, "session-services.js")).href;
    const mod = await import(`${url}?t=${Math.random()}`);
    return mod.resolveDbId;
}

test("a local: id is returned unchanged", async () => {
    const resolveDbId = await loadResolveDbId();
    assert.equal(resolveDbId("local:foo"), "local:foo");
});

test("a nested path with an extension resolves to its file stem", async () => {
    const resolveDbId = await loadResolveDbId();
    assert.equal(resolveDbId("a/b/c.db"), "local:c");
});

test("an extensionless path resolves to its last segment", async () => {
    const resolveDbId = await loadResolveDbId();
    assert.equal(resolveDbId("a/b/uworld-step2-2025"), "local:uworld-step2-2025");
});

test("null and empty paths resolve to null", async () => {
    const resolveDbId = await loadResolveDbId();
    assert.equal(resolveDbId(null), null);
    assert.equal(resolveDbId(""), null);
});

test("settings-config uses the shared helper, not a local copy", async () => {
    const fs = require("node:fs");
    const src = fs.readFileSync(path.join(ASSETS, "settings-config.js"), "utf8");
    assert.match(src, /import \{[^}]*resolveDbId[^}]*\} from "\.\/session-services\.js"/);
    assert.equal((src.match(/function resolveDbId\(/g) || []).length, 0, "no local resolveDbId may remain");
});
