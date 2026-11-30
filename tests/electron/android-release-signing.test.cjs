const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const cp = require('child_process');

function read(relativePath) {
  return fs.readFileSync(path.join(process.cwd(), relativePath), 'utf8');
}

test('Tauri Android release signing keystore is preserved and never tracked', () => {
  const root = process.cwd();

  assert.equal(
    fs.existsSync(path.join(root, 'android', 'release-key.jks')),
    true,
    'release keystore must stay on disk for Tauri AAB/APK signing'
  );
  assert.equal(
    fs.existsSync(path.join(root, 'android', 'release-signing.properties')),
    true,
    'signing properties must stay on disk so upgrades install over older versions'
  );

  const tracked = cp.execSync(
    'git ls-files android/release-key.jks android/release-signing.properties',
    { cwd: root }
  ).toString().trim();
  assert.equal(tracked, '', 'signing material must never be committed');

  const rootIgnore = read('.gitignore');
  assert.match(rootIgnore, /^\*\.jks$/m, 'root gitignore should ignore all jks keystores');
  assert.match(rootIgnore, /^release-signing\.properties$/m, 'root gitignore should ignore signing properties');

  const androidIgnore = read('android/.gitignore');
  assert.match(androidIgnore, /^release-signing\.properties$/m, 'android gitignore should ignore signing properties');
  assert.match(androidIgnore, /^release-key\.jks$/m, 'android gitignore should ignore the release keystore');
});