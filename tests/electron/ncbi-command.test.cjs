const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

// Source guard for the confined NCBI transport (src-tauri/src/ncbi.rs):
// the command is registered, and the module can only name one API host.

const LIB_RS = path.join(process.cwd(), 'src-tauri', 'src', 'lib.rs');
const NCBI_RS = path.join(process.cwd(), 'src-tauri', 'src', 'ncbi.rs');

test('ncbi_request is registered with its state', () => {
  const src = fs.readFileSync(LIB_RS, 'utf8');
  assert.match(src, /^mod ncbi;$/m);
  assert.match(src, /\.manage\(ncbi::NcbiState::new\(\)\)/);
  const start = src.indexOf('generate_handler![');
  assert.notEqual(start, -1, 'generate_handler! missing');
  const end = src.indexOf('])', start);
  const handlers = src.slice(start, end);
  assert.ok(handlers.includes('ncbi::ncbi_request'), 'ncbi_request missing from generate_handler!');
});

test('ncbi.rs can only name the eutils host', () => {
  const src = fs.readFileSync(NCBI_RS, 'utf8');
  // Every absolute URL literal in the source. The user-agent repo URL is the
  // only allowed non-eutils one.
  const hosts = [...src.matchAll(/https?:\/\/([^/\s"'`]+)/g)].map((m) => m[1]);
  assert.ok(hosts.includes('eutils.ncbi.nlm.nih.gov'), 'eutils host missing');
  const unexpected = hosts.filter((h) => h !== 'eutils.ncbi.nlm.nih.gov' && h !== 'github.com');
  assert.deepEqual(unexpected, [], `unexpected host(s): ${unexpected.join(', ')}`);
  assert.equal(
    hosts.filter((h) => h === 'github.com').length,
    1,
    'github.com must appear once, in the user agent'
  );
});
