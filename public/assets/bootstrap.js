      // Synchronous stub first — classic scripts call getRuntime() immediately
      var _runtime = null;
      window.getRuntime = function() { return _runtime; };
      window.isNativeRuntime = function() { return !!(window.__TAURI__ || window.electronAPI?.isElectron); };
      window.isTauri = function() { return !!window.__TAURI__; };
      window.isElectron = function() { return !!window.electronAPI?.isElectron; };
      window.__RUNTIME_PROMISE__ = (async function() {
        if (window.__TAURI__) {
          try { var mod = await import('./runtime-tauri.js'); _runtime = mod.createTauriRuntime(); } catch(e) { console.warn('[runtime-bridge] Tauri init failed:', e); }
        }
        return _runtime;
      })();

      // Explicit lifecycle handle for the reversible installs in this
      // classic script. WHY: boot auto-installs exactly as before;
      // __MM_BOOTSTRAP__.dispose() (idempotent) is the teardown for
      // tests/HMR/shutdown. Sections register closured teardowns for
      // listeners/fetch patches they own. One-shot work with no
      // inverse — the runtime promise above, the stale-service-worker
      // sweep, navigator.storage.persist() — is deliberately not
      // reversed: there is nothing live to undo.
      window.__MM_BOOTSTRAP__ = (function() {
        var teardowns = [];
        var disposed = false;
        return {
          registerTeardown: function(fn) {
            if (typeof fn !== 'function') return;
            // Late registration (incl. from a teardown running right now):
            // a disposed registry never iterates again, so run it now or
            // it would silently leak.
            if (disposed) { try { fn(); } catch (e) {} return; }
            teardowns.push(fn);
          },
          isDisposed: function() { return disposed; },
          dispose: function() {
            if (disposed) return;
            disposed = true;
            for (var i = teardowns.length - 1; i >= 0; i--) {
              try { teardowns[i](); } catch (e) {}
            }
            teardowns = [];
          }
        };
      })();

      // Atmosphere (the sparkle dot field painted by the theme CSS) follows
      // the motion preference: off under reduced motion, live on change.
      (function() {
        var mq = window.matchMedia('(prefers-reduced-motion: reduce)');
        function apply() {
          if (mq.matches) document.documentElement.setAttribute('data-atmosphere', 'off');
          else document.documentElement.removeAttribute('data-atmosphere');
        }
        apply();
        if (mq.addEventListener) mq.addEventListener('change', apply);
        else if (mq.addListener) mq.addListener(apply);
        window.__MM_BOOTSTRAP__.registerTeardown(function() {
          if (mq.removeEventListener) mq.removeEventListener('change', apply);
          else if (mq.removeListener) mq.removeListener(apply);
          document.documentElement.removeAttribute('data-atmosphere');
        });
      })();

      // Kill stale service workers immediately, but keep the current app's
      // generated SW (`./sw.js`). Unregistering every registration broke the
      // offline PWA shell on reload.
      if ('serviceWorker' in navigator) {
        navigator.serviceWorker.getRegistrations().then(function(regs) {
          var stale = [];
          for (var i = 0; i < regs.length; i++) {
            var url = (regs[i].active && regs[i].active.scriptURL) || (regs[i].installing && regs[i].installing.scriptURL) || (regs[i].waiting && regs[i].waiting.scriptURL) || '';
            if (!/\/sw\.js$/.test(url)) { regs[i].unregister(); stale.push(url); }
          }
          if (stale.length) console.log('[App] Unregistered', stale.length, 'stale service worker(s)');
        });
      }

      // Best-effort persistence so imported DBs/user data are not evicted.
      if (navigator.storage && navigator.storage.persist) { navigator.storage.persist(); }

      // ------------------------------------------------------------------
      // Local data plumbing (merged from legacy patch.js, 2026-08-26)
      // PWA IndexedDB blob store, File System Access handle store, and the
      // fetch interceptor for local-databases resolution.
      // No hardcoded catalog: discovery/index comes from manifests + live scans.
      // Must run before the app bundle.
      // ------------------------------------------------------------------
      (function() {
        var BOOT_LOG = '[MingMing bootstrap]';
        var DATABASE_ROOT = './local-databases';
        var PATCH_VERSION = '20260509';
        function bootLog() { console.log.apply(console, [BOOT_LOG].concat([].slice.call(arguments))); }
        function bootWarn() { console.warn.apply(console, [BOOT_LOG].concat([].slice.call(arguments))); }
        function bootErr() { console.error.apply(console, [BOOT_LOG].concat([].slice.call(arguments))); }

        // ---- PWA IndexedDB store ----
        if (!window.__PWA_DB_STORE__) {
          var DB_NAME = 'MingMingPWADB', STORE_NAME = 'databaseFiles';
          function openIdb() {
            return new Promise(function(resolve, reject) {
              var req = indexedDB.open(DB_NAME, 1);
              req.onupgradeneeded = function() {
                var db = req.result;
                if (!db.objectStoreNames.contains(STORE_NAME)) db.createObjectStore(STORE_NAME);
              };
              req.onsuccess = function() { resolve(req.result); };
              req.onerror = function() { reject(req.error); };
            });
          }
          function tx(mode, fn) {
            return openIdb().then(function(db) {
              return new Promise(function(resolve, reject) {
                var t = db.transaction(STORE_NAME, mode);
                var req = fn(t.objectStore(STORE_NAME));
                var result;
                req.onsuccess = function() { result = req.result; };
                t.oncomplete = function() { db.close(); resolve(result); };
                t.onerror = function() { db.close(); reject(t.error || req.error); };
              });
            });
          }
          window.__PWA_DB_STORE__ = {
            put: function(key, blob) { return tx('readwrite', function(s) { return s.put(blob, key); }); },
            get: function(key) { return tx('readonly', function(s) { return s.get(key); }); },
            keys: function() { return tx('readonly', function(s) { return s.getAllKeys(); }); },
            remove: function(key) { return tx('readwrite', function(s) { return s.delete(key); }); },
            clear: function() { return tx('readwrite', function(s) { return s.clear(); }); }
          };
          bootLog('PWA IndexedDB store initialized');
        }

        // ---- PWA handle store (DirectoryHandle persistence) ----
        if (!window.__PWA_HANDLE_STORE__) {
          var HANDLE_DB_NAME = 'MingMingPWAHandles', HANDLE_STORE_NAME = 'handles';
          function openHandleDb() {
            return new Promise(function(resolve, reject) {
              var req = indexedDB.open(HANDLE_DB_NAME, 1);
              req.onupgradeneeded = function() {
                var db = req.result;
                if (!db.objectStoreNames.contains(HANDLE_STORE_NAME)) db.createObjectStore(HANDLE_STORE_NAME);
              };
              req.onsuccess = function() { resolve(req.result); };
              req.onerror = function() { reject(req.error); };
            });
          }
          function htx(mode, fn) {
            return openHandleDb().then(function(db) {
              return new Promise(function(resolve, reject) {
                var t = db.transaction(HANDLE_STORE_NAME, mode);
                var req = fn(t.objectStore(HANDLE_STORE_NAME));
                var result;
                req.onsuccess = function() { result = req.result; };
                t.oncomplete = function() { db.close(); resolve(result); };
                t.onerror = function() { db.close(); reject(t.error || req.error); };
              });
            });
          }
          window.__PWA_HANDLE_STORE__ = {
            put: function(key, data) { return htx('readwrite', function(s) { return s.put(data, key); }); },
            get: function(key) { return htx('readonly', function(s) { return s.get(key); }); },
            clear: function() { return htx('readwrite', function(s) { return s.clear(); }); }
          };
          bootLog('PWA handle store initialized');
        }
        window.__PWA_ROOT_HANDLE__ = null;
        window.__PWA_MANIFEST__ = null;
        window.__PWA_RESOLVE_FILE__ = async function(relativePath) {
          var root = window.__PWA_ROOT_HANDLE__;
          if (!root) return null;
          var parts = relativePath.split('/').filter(Boolean);
          var current = root;
          for (var i = 0; i < parts.length - 1; i++) {
            try { current = await current.getDirectoryHandle(parts[i]); } catch (e) { return null; }
          }
          try {
            var fileHandle = await current.getFileHandle(parts[parts.length - 1]);
            return await fileHandle.getFile();
          } catch (e) { return null; }
        };
        window.__PWA_ENSURE_PERMISSION__ = async function() {
          if (!window.__PWA_HANDLE_STORE__) return null;
          try {
            var data = await window.__PWA_HANDLE_STORE__.get('root');
            if (!data || !data.handle) return null;
            var perm = await data.handle.queryPermission({ mode: 'readwrite' });
            if (perm === 'granted') {
              window.__PWA_ROOT_HANDLE__ = data.handle;
              window.__PWA_MANIFEST__ = data;
              bootLog('Handle permission verified:', data.name);
              return data;
            }
            if (perm === 'prompt') {
              perm = await data.handle.requestPermission({ mode: 'readwrite' });
              if (perm === 'granted') {
                window.__PWA_ROOT_HANDLE__ = data.handle;
                window.__PWA_MANIFEST__ = data;
                bootLog('Handle permission granted:', data.name);
                return data;
              }
            }
            bootWarn('Handle permission denied');
            window.__PWA_ROOT_HANDLE__ = null;
            window.__PWA_MANIFEST__ = null;
            return null;
          } catch (e) {
            bootErr('Permission check failed:', e);
            return null;
          }
        };

        // ---- Fetch interceptor ----
        var originalFetch = window.fetch.bind(window);
        // wry's .localhost HTTP mapping for custom protocols exists only on Windows (WebView2)
        // and Android. On Linux/macOS (WebKitGTK/WKWebView) the scheme is registered natively.
        var tauriNeedsSchemeHttpWorkaround = (function() {
          var v = window.__APP_VERSION__ || '';
          if (v.includes('-win') || v.includes('-android')) return true;
          if (v.includes('-linux') || v.includes('-mac') || v.includes('-ios')) return false;
          return /Windows|Android/i.test(navigator.userAgent);
        })();
        function mimeFor(ext) {
          return { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif',
                   svg: 'image/svg+xml', webp: 'image/webp', ico: 'image/x-icon' }[ext] || 'application/octet-stream';
        }
        var installedFetch = async function() {
          var args = arguments;
          var input = args[0];
          var url = typeof input === 'string' ? input : (input && input.url) || '';
          if (window.__TAURI__ && tauriNeedsSchemeHttpWorkaround && url.startsWith('mingming-local://')) {
            args[0] = url.replace(/^mingming-local:\/\//, 'http://mingming-local.localhost/');
            return originalFetch.apply(window, args);
          }
          // Local databases index: dynamic endpoint, then static file, else empty (no hardcoded catalog).
          if (typeof url === 'string' && url.includes('/local-databases/index.json')) {
            var dynamicRes = await originalFetch.apply(window, args);
            if (dynamicRes.ok) return dynamicRes;
            bootWarn('Dynamic local DB index fetch failed, falling back to static file');
            var staticRes = await originalFetch('./local-databases/index.json?v=' + PATCH_VERSION);
            if (staticRes.ok) return staticRes;
            bootWarn('Static local DB index also failed, returning empty index');
            return new Response(JSON.stringify({ resources: [], generatedAt: new Date().toISOString() }),
                                { status: 200, headers: { 'Content-Type': 'application/json' } });
          }
          // Database / media file intercept (path-derived, no hardcoded catalog lookup)
          if (typeof url === 'string' && (url.endsWith('.db') || url.includes('/database/') || url.includes('/databases/') || url.includes('/local-databases/'))) {
            try {
              // Direct fetch for explicit local-databases paths (bundled/dev/PWA assets)
              if (url.includes('/local-databases/')) {
                var directRes = await originalFetch.apply(window, args);
                if (directRes.ok) return directRes;
              }
              // PWA: File System Access API before IndexedDB
              if (window.__PWA_ROOT_HANDLE__ && window.__PWA_RESOLVE_FILE__) {
                var pwaPath = typeof url === 'string' && url.includes('/local-databases/')
                  ? decodeURIComponent(url.split('/local-databases/').pop().split('?')[0]) : null;
                if (pwaPath) {
                  var file = await window.__PWA_RESOLVE_FILE__(pwaPath);
                  if (file) {
                    bootLog('File served from handle:', pwaPath);
                    var buffer = await file.arrayBuffer();
                    return new Response(buffer, { status: 200, headers: { 'Content-Type': mimeFor(pwaPath.split('.').pop().toLowerCase()) } });
                  }
                }
              }
              // PWA: IndexedDB blob fallback (keyed by path relative to local-databases/ or filename)
              if (window.__PWA_DB_STORE__) {
                var localDbMatch = url.match(/\/local-databases\/(.+)/i);
                var filename = decodeURIComponent(url.split('/').pop().split('?')[0]);
                var idbKey = localDbMatch ? decodeURIComponent(localDbMatch[1].split('?')[0]) : filename;
                var blob = await window.__PWA_DB_STORE__.get(idbKey);
                if (!blob) blob = await window.__PWA_DB_STORE__.get(filename);
                if (blob) {
                  bootLog('Database served from IndexedDB:', idbKey);
                  return new Response(blob, { status: 200, headers: { 'Content-Type': mimeFor((idbKey.split('.').pop() || '').toLowerCase()) } });
                }
              }
            } catch (e) {
              bootErr('DB intercept failed:', e);
            }
          }
          return originalFetch.apply(window, args);
        };
        window.fetch = installedFetch;
        window.__MM_BOOTSTRAP__.registerTeardown(function() {
          // Only unwrap when this layer is still head of the chain:
          // later layers (local-resource-resolver) wrap this fetch and
          // own the head, so restoring here would break their chain.
          if (window.fetch === installedFetch) window.fetch = originalFetch;
        });

        // <img src> subresource requests bypass the patched window.fetch, so
        // imported icons/media that live only in the PWA blob store fail with
        // a 404 on static hosting. On error, re-fetch through the interceptor
        // above and swap in an object URL from the returned blob.
        async function onImgBlobError(e) {
          var img = e.target;
          if (!img || img.tagName !== 'IMG' || img.dataset.mmBlobFixed) return;
          var src = img.getAttribute('src') || '';
          if (src.indexOf('/local-databases/') < 0) return;
          img.dataset.mmBlobFixed = '1';
          try {
            var res = await window.fetch(src);
            if (!res.ok) return;
            var blob = await res.blob();
            var objUrl = URL.createObjectURL(blob);
            var prev = img.src;
            img.src = objUrl;
            img.addEventListener('load', function () {
              if (prev && objUrl) setTimeout(function () { try { URL.revokeObjectURL(objUrl); } catch (_) {} }, 1000);
            }, { once: true });
          } catch (_) {}
        }
        document.addEventListener('error', onImgBlobError, true);
        window.__MM_BOOTSTRAP__.registerTeardown(function() {
          document.removeEventListener('error', onImgBlobError, true);
        });
      })();

    // ------------------------------------------------------------------
    // Service Worker Registration (web only, not Tauri/Electron)
    // ------------------------------------------------------------------
    (function() {
      const isElectronRuntime =
        window.location.protocol === 'file:' ||
        Boolean(window.electronAPI) ||
        Boolean(window.electron) ||
        /\bElectron\b/i.test(window.navigator.userAgent);
      const isTauriRuntime = Boolean(window.__TAURI__);

      if ('serviceWorker' in navigator && !isElectronRuntime && !isTauriRuntime) {
        function registerSwOnLoad() {
          navigator.serviceWorker
            .register('./sw.js')
            .then(registration => {
              console.log('SW registered: ', registration);
            })
            .catch(registrationError => {
              console.log('SW registration failed (non-critical): ', registrationError);
            });
        }
        window.addEventListener('load', registerSwOnLoad);
        window.__MM_BOOTSTRAP__.registerTeardown(function() {
          window.removeEventListener('load', registerSwOnLoad);
        });
      } else {
        console.log('[App] Skipping service worker registration (Electron, Tauri, or file protocol)');
      }
    })();

// ------------------------------------------------------------------
// Boot loader teardown: keep #mm-boot-loader (a fixed overlay, sibling of
// #root) on screen until the first route has actually rendered into <main>.
// React's mount alone is not enough — the home chunk is lazy, so the shell
// (header only) commits first and an empty panel would otherwise flash.
// Nothing here waits on a timer: the loader is removed on the mutation that
// puts real content into <main>, i.e. exactly when the app is ready.
// A 15 s ceiling is a safety net only.
// ------------------------------------------------------------------
(function bootLoaderTeardown() {
  var removed = false;
  function remove() {
    if (removed) return;
    removed = true;
    var el = document.getElementById('mm-boot-loader');
    if (el) el.parentNode && el.parentNode.removeChild(el);
  }
  var ceiling = setTimeout(remove, 15000);
  function check() {
    if (removed) return;
    var main = document.querySelector('main');
    if (main && main.children.length > 0 && !main.querySelector('.animate-spin')) {
      removed = true;
      clearTimeout(ceiling);
      var el = document.getElementById('mm-boot-loader');
      if (el) el.parentNode && el.parentNode.removeChild(el);
      try { obs.disconnect(); } catch (e) {}
    }
  }
  var obs = null;
  function start() {
    obs = new MutationObserver(check);
    obs.observe(document.documentElement, { childList: true, subtree: true });
    check();
  }
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', start, { once: true });
  } else {
    start();
  }
  // The loader self-tears-down once content lands (disconnect +
  // clearTimeout above); this covers dispose() before that point:
  // take the loader off screen and stop the watchers.
  window.__MM_BOOTSTRAP__.registerTeardown(function() {
    remove();
    clearTimeout(ceiling);
    document.removeEventListener('DOMContentLoaded', start);
    if (obs) { try { obs.disconnect(); } catch (e) {} obs = null; }
  });
})();
