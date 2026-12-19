# Node tests (`tests/electron`)

Source-level tests that run without a browser or a Tauri window.

```bash
npm run test:electron                          # every *.test.cjs
node --test tests/electron/<name>.test.cjs      # one file
```

The files are CommonJS (`.cjs`) even though `package.json` is `"type": "module"`.

## Test tiers

**Behavioural is the default.** A test should import the real module and assert
on what it does: return values, rows written, DOM output, adapter routing. Prefer
this tier always.

**Source-grep is the exception.** A test may read a file and match text only when
the invariant really is source-only:

- **CSS tokens** - a class or custom property that must exist in a stylesheet.
- **JSX wiring** - an export/import or component hookup that has no runtime seam.
- **Removal guards** - proof that a deleted path stays deleted (`ai-quiz-generator-removed`).
- **Build artifacts** - generated output, staging rules, packaging config.

**Rule:** a new test must be behavioural unless the invariant is source-only.
When it is source-only, say why in a comment at the top of the test. A grep that
merely restates the implementation is not a test - it passes when the code is
broken in the same shape.

## Shared harness

Fixtures live in `fixtures/`:

| Fixture | Purpose |
|---|---|
| `module-hook.mjs` | Generic resolve hook. `MM_TEST_STUBS` (JSON) maps a specifier to a fixture: `{"./index.js":"index-stub.mjs"}`. Set it before `register(...)`. |
| `index-stub.mjs` | The browser-only parts of the app barrel: no-op `logger`, `safeLocalStorage` over `globalThis.localStorage`, `getUserId`, and the image interceptor's `unifiedResourceManager`. |
| `dom-stub.cjs` | Small DOM: elements/text nodes, `Node` constants, `TreeWalker` + `NodeFilter`, `parentElement.closest`, and a `Range` with `extractContents`/`insertNode`. |
| `settings-config-hook.mjs` | Bespoke hook for the progress-storage tests (generation-stamped module graph). |
| `image-protocol-hook.mjs` | Bespoke hook for the image interceptor tests. |

Registering a hook is process-wide, and `node --test` runs each file in its own
process - so a hook set up in one file cannot leak into another.

Example:

```js
process.env.MM_TEST_STUBS = JSON.stringify({ './index.js': 'index-stub.mjs' });
register(pathToFileURL(path.join(__dirname, 'fixtures', 'module-hook.mjs')));
const { getUserId } = await import(pathToFileURL(consumerPath).href);
```

These tests are not proof of correctness on their own. Drive the running app
(`npm run dev` + Playwright, or `npm run tauri:dev` for native paths) when the
change is user-visible.
