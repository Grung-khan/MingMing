// Build the browser WASM artifacts served from public/wasm/ (gitignored).
// Called by `npm run build:wasm`, and by predev/prestart so Vite always has
// a current worker + Rust glue + sqlite-wasm engine.
const fs = require("fs");
const path = require("path");
const { spawnSync } = require("child_process");

const root = path.resolve(__dirname, "..");
const crateDir = path.join(root, "wasm", "mm-web-core");
const wasmPath = path.join(crateDir, "target", "wasm32-unknown-unknown", "release", "mm_web_core.wasm");
const outDir = path.join(root, "public", "wasm");
const sqliteDist = path.join(root, "node_modules", "@sqlite.org", "sqlite-wasm", "dist");

function run(cmd, args, label) {
    const r = spawnSync(cmd, args, { cwd: root, stdio: "inherit" });
    if (r.status !== 0) {
        console.error(`${label} failed (${cmd})`);
        process.exit(r.status == null ? 1 : r.status);
    }
}

run("cargo", [
    "build",
    "--manifest-path",
    path.join(crateDir, "Cargo.toml"),
    "--target",
    "wasm32-unknown-unknown",
    "--release"
], "Rust WASM build");

run("wasm-bindgen", [
    wasmPath,
    "--out-dir",
    outDir,
    "--target",
    "web",
    "--out-name",
    "mm_web_core"
], "wasm-bindgen");

if (!fs.existsSync(path.join(sqliteDist, "sqlite3.wasm")) || !fs.existsSync(path.join(sqliteDist, "index.mjs"))) {
    console.error("sqlite-wasm distribution missing — run npm install");
    process.exit(1);
}
fs.mkdirSync(outDir, { recursive: true });
fs.copyFileSync(path.join(sqliteDist, "index.mjs"), path.join(outDir, "sqlite3.mjs"));
fs.copyFileSync(path.join(sqliteDist, "sqlite3.wasm"), path.join(outDir, "sqlite3.wasm"));
console.log(`WASM artifacts ready in ${path.relative(root, outDir)}`);
