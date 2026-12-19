// ----------------------------------------------------------------
// flashcard-resources.js - one flashcard-resource discovery
// ----------------------------------------------------------------
// Flashcard resources used to be discovered three different ways: the
// bank manager, the deck tabs and the manifest-name effect each resolved
// the loader, filtered the installed resources and normalised the
// manifest themselves. This leaf does it once and caches the promise.
//
// The loader is looked up on the barrel first and the vendor facade
// second (classic scripts and lazy modules see different globals). This
// is deliberately NOT unifiedDatabaseService - flashcard resources are
// local resource files, not content databases.
//
// Exports: discoverFlashcardResources
// Imports: logger.js (index.js / vendor.js are resolved lazily)
// Used by: FlashcardViewer.js, FlashcardModeWrapper.js
// ----------------------------------------------------------------

import { logger } from "./logger.js";

let discoveryPromise = null;

async function resolveLoader() {
    try {
        const mod = await import("./index.js");
        if (mod.localResourceLoader) return mod.localResourceLoader;
    } catch {}
    try {
        const mod = await import("./vendor.js");
        if (mod.localResourceLoader) return mod.localResourceLoader;
    } catch {}
    return null;
}

async function installedResources(loader) {
    let downloaded = [];
    if (loader && "function" == typeof loader.getDownloadedResources) {
        try {
            downloaded = await loader.getDownloadedResources();
        } catch {
            downloaded = [];
        }
    }
    if (Array.isArray(downloaded) && 0 !== downloaded.length) return downloaded;
    // Nothing on disk: fall back to the catalog, if the loader has one.
    try {
        if ("function" == typeof loader.getResourcesByTypePreferCache) {
            return (await loader.getResourcesByTypePreferCache("flashcard")) || [];
        }
        if ("function" == typeof loader.getResourcesByType) {
            return (await loader.getResourcesByType("flashcard")) || [];
        }
    } catch {}
    return [];
}

async function loadFlashcardResources() {
    const loader = await resolveLoader();
    if (!loader) return [];
    const downloaded = await installedResources(loader);
    // One entry per resource folder. The manifest may live on the wrapper or
    // be the wrapper itself; entries whose id is the actual folder name win
    // over aliases (e.g. step2-flashcards over step2-flashcards-demo).
    const byDir = new Map;
    for (const resource of Array.isArray(downloaded) ? downloaded : []) {
        if (!resource) continue;
        const manifest = resource.manifest && "object" == typeof resource.manifest ? resource.manifest : resource;
        const resourceId = resource.resourceId || resource.id || manifest.resourceId || manifest.id;
        if (!resourceId) continue;
        const type = manifest.type || manifest.adapter || resource.type;
        if (type && "flashcard" !== type) continue;
        const localDir = resource.localDir || resourceId, entry = {
            resourceId,
            localDir,
            manifest
        }, current = byDir.get(localDir);
        if (!current || current.resourceId !== localDir && resourceId === localDir) byDir.set(localDir, entry);
    }
    return [ ...byDir.values() ];
}

// Cached: the installed resources do not change during a session.
export function discoverFlashcardResources() {
    return discoveryPromise || (discoveryPromise = loadFlashcardResources().catch(error => (logger.warn("[FlashcardResources] Discovery failed", error), [])));
}
