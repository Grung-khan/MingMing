// settings-config-hook.mjs — resolve hook for the settings-config.js tests.
//
// Two jobs:
//   1. Redirect the two modules that cannot load in Node (the browser
//      vendor bundle and the app barrel behind the resource manager).
//   2. Stamp every relative import with a "generation" so a new generation
//      is a genuinely fresh module graph. The repository and the progress
//      service are module singletons; without this a simulated restart
//      would keep the previous instance's in-memory cache and the test
//      would be measuring nothing.
//
// The generation is read from the file named by MINGMING_TEST_GEN_FILE, so
// the test can bump it between boots.

import { readFileSync } from "node:fs";

const GEN_FILE = process.env.MINGMING_TEST_GEN_FILE;

function generation() {
  if (!GEN_FILE) return "0";
  try {
    return readFileSync(GEN_FILE, "utf8").trim() || "0";
  } catch {
    return "0";
  }
}

export async function resolve(specifier, context, next) {
  if (specifier === "./unified-resource-manager.js") {
    return { url: new URL("./unified-resource-manager-stub.mjs", import.meta.url).href, shortCircuit: true };
  }
  if (specifier === "./vendor.js") {
    return { url: new URL("./vendor-stub.mjs", import.meta.url).href, shortCircuit: true };
  }
  if (specifier.startsWith("./") && context.parentURL) {
    const url = new URL(specifier, context.parentURL);
    url.searchParams.set("gen", generation());
    return { url: url.href, shortCircuit: true };
  }
  return next(specifier, context);
}
