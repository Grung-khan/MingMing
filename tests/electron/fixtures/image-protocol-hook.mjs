// image-protocol-hook.mjs — resolve hook for the image interceptor tests.
//
// The interceptor imports the app barrel (./index.js) for the logger and
// the resource manager, and the browser vendor bundle (./vendor.js).
// Both are stubbed here so the real interceptor code can run in Node
// against the real content library on disk.
//
// The image cache is stubbed too: the real service keeps a cleanup interval
// alive, which would stop the test process from exiting.

export async function resolve(specifier, context, next) {
  if (specifier === "./index.js") {
    return { url: new URL("./index-stub.mjs", import.meta.url).href, shortCircuit: true };
  }
  if (specifier === "./vendor.js") {
    return { url: new URL("./vendor-stub.mjs", import.meta.url).href, shortCircuit: true };
  }
  if (specifier === "./ImageCacheService.js") {
    return { url: new URL("./image-cache-stub.mjs", import.meta.url).href, shortCircuit: true };
  }
  return next(specifier, context);
}
