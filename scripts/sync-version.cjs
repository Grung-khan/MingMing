const fs = require('fs');
const path = require('path');

const root = path.resolve(__dirname, '..');
const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
const version = pkg.version;

// Sync to Cargo.toml
const cargoPath = path.join(root, 'src-tauri', 'Cargo.toml');
let cargo = fs.readFileSync(cargoPath, 'utf8');
const cargoUpdated = cargo.replace(/^version\s*=\s*".*"$/m, `version = "${version}"`);
if (cargoUpdated !== cargo) {
  fs.writeFileSync(cargoPath, cargoUpdated, 'utf8');
  console.log(`  Cargo.toml -> ${version}`);
}

// Sync to tauri.conf.json
const tauriConfPath = path.join(root, 'src-tauri', 'tauri.conf.json');
let tauriConf = fs.readFileSync(tauriConfPath, 'utf8');
const tauriUpdated = tauriConf.replace(
  /"version"\s*:\s*"[^"]*"/,
  `"version": "${version}"`
);
if (tauriUpdated !== tauriConf) {
  fs.writeFileSync(tauriConfPath, tauriUpdated, 'utf8');
  console.log(`  tauri.conf.json -> ${version}`);
}
