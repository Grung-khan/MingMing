// module-hook.mjs - a generic resolve hook for the Node test harness.
//
// The app modules import browser-only modules (the app barrel, the vendor
// bundle) that cannot load in Node. Instead of one bespoke hook per test,
// this one reads the mapping from MM_TEST_STUBS as JSON:
//
//   MM_TEST_STUBS='{"./index.js":"index-stub.mjs",
//                   "./vendor.js":"vendor-stub.mjs"}'
//
// Keys are specifiers exactly as the consumer imports them. Values are
// either a URL (file:, data:, ...), an absolute path, or a path relative to
// this fixtures directory. A test therefore declares only what it stubs, and
// anything undeclared resolves normally (and fails loudly if it cannot).
//
// Register it with node:module:
//   register(pathToFileURL(path.join(FIXTURES, 'module-hook.mjs')));
// Set MM_TEST_STUBS before registering - the map is read once at load.

import { pathToFileURL } from 'node:url';

function loadStubs() {
  const raw = process.env.MM_TEST_STUBS;
  if (!raw) return {};
  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch (error) {
    throw new Error(`MM_TEST_STUBS is not valid JSON: ${error.message}`);
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('MM_TEST_STUBS must be a JSON object of { specifier: fixture }');
  }
  return parsed;
}

const STUBS = loadStubs();

function stubUrl(target) {
  // A URL with a scheme (file:, data:, node:, ...) is used as-is.
  if (/^[a-z][a-z0-9+.-]*:/i.test(target)) return target;
  // An absolute path becomes a file URL; anything else is relative to the
  // fixtures directory this hook lives in.
  if (target.startsWith('/')) return pathToFileURL(target).href;
  return new URL(target, import.meta.url).href;
}

export async function resolve(specifier, context, next) {
  const target = STUBS[specifier];
  if (target) {
    return { url: stubUrl(String(target)), shortCircuit: true };
  }
  return next(specifier, context);
}
