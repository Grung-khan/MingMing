// ----------------------------------------------------------------
// imageInterceptor.js — Image URL interception and local media loading
// ----------------------------------------------------------------
// Intercepts image loading in DOM elements and replaces remote URLs with
// local media from indexedDB or filesystem handles. Provides the ImageLoader
// singleton, utility functions for processing HTML images, and local media
// resolution via resourceManager.
//
// Exports: I (ImageLoaderModule), a (imageLoader), b (ImageUtils),
//          i (interceptImagesInElement), l (loadMediaFromLocal),
//          p (processImagesInHtml)
// Imports: logger from logger.js; resourceManager from unified-resource-manager.js; imageCacheService from ImageCacheService.js
// Used by: bundle, image-observers.js
// ----------------------------------------------------------------
var defineProperty = Object.defineProperty;

import { logger as logger } from "./logger.js";
import { unifiedResourceManager as resourceManager } from "./unified-resource-manager.js";

import { base64ToBytes } from "./helpers.js";

import { imageCacheService } from "./ImageCacheService.js";

import { getRuntime } from "./runtime-bridge.js";

const MEDIA_FOLDER_VARIANTS = ["media","media-E","media-e","Images","images","Image","image","Picture","picture","pictures","Pictures"];
const UI_ICON_NAMES = new Set(["settings.svg","settings.png","gear.svg","icon.svg","logo.svg","hammer.png","hammer 2.png"]);
const IMAGE_EXTENSIONS = new Set(["jpg","jpeg","png","gif","webp","svg","bmp","ico","tiff","tif","avif","heic","heif"]);
const MEDIA_EXTENSIONS = new Set([...IMAGE_EXTENSIONS, "mp3","wav","ogg","oga","m4a","aac","flac","mp4","webm","mov","avi","mkv","m4v"]);

// ROADMAP §P2c item 5: the Tauri media read used to come back as one
// base64 string inside a JSON object; decoding it re-authored every image
// in JS. The command now answers with the raw bytes (the invoke resolves
// an ArrayBuffer) — this helper remains for the old JSON shape as a
// fallback, and shares the decode loop with the rest of the app.
function base64StringToBytes(base64) {
    try {
        return base64ToBytes(base64);
    } catch (_) {
        return null;
    }
}

// Either the raw ArrayBuffer the command resolves today, or the old
// {buffer: <base64>} JSON object. Empty answers count as a miss, as the
// old `result.buffer` truthiness check did.
function readResultToBytes(result) {
    if (result instanceof ArrayBuffer) return new Uint8Array(result);
    if (result && result.buffer) return base64StringToBytes(result.buffer);
    return null;
}

const ImageLoader = class {
    constructor() {}
    static getInstance() {
        return ImageLoader.instance || (ImageLoader.instance = new ImageLoader), ImageLoader.instance;
    }
    async loadImage(dbPath, imagePath) {
        try {
            if (!imagePath || imagePath === "undefined" || imagePath === "null") return "";
            if (!dbPath || dbPath === "undefined") return "";
            const isAndroid = !!(window.Capacitor && window.Capacitor.Plugins && (window.Capacitor.Plugins.MingMingZipImporter || window.Capacitor.Plugins.DatabaseZipImporter || window.Capacitor.Plugins.ZipImporter));
            const isTauriAndroid = window.__TAURI__ && navigator.userAgent.includes('Android');
            const isTauriDesktop = !!(window.__TAURI__ && !isTauriAndroid);
            const rt = isTauriDesktop ? getRuntime() : null;
            if (!dbPath.toLowerCase().startsWith("local:")) {
                if (isTauriDesktop && rt?.readLocalDbFile) {
                    const variants = [imagePath];
                    const filename = imagePath.split("/").pop();
                    if (filename) {
                        const stripped = this._stripPrefix(filename);
                        if (stripped !== filename) variants.push(stripped);
                    }
                    for (const v of variants) {
                        for (const folder of MEDIA_FOLDER_VARIANTS) {
                            const rel = dbPath + "/" + folder + "/" + v;
                            try {
                                const result = await rt.readLocalDbFile(rel);
                                const bytes = readResultToBytes(result);
                                if (bytes && bytes.length) {
                                    const blob = new Blob([bytes], { type: this.getMimeType(v) });
                                    return URL.createObjectURL(blob);
                                }
                            } catch (_) {}
                        }
                    }
                    return "";
                }
                const httpUrl = this.loadFromHTTP(dbPath, imagePath);
                return httpUrl || "";
            }
            const resourceId = dbPath.substring(6);
            let normalizedPath = imagePath.replace(/^\/+/, "");
            try { normalizedPath = decodeURIComponent(normalizedPath); } catch {}
            const filename = normalizedPath.split("/").pop();
            if (!filename || !this._shouldAttemptFix(filename)) return "";
            window.__activeResourceId = resourceId;
            const directResult = await resourceManager.getResourceFile(resourceId, normalizedPath);
            if (directResult) {
                const mimeType = this.getMimeType(normalizedPath);
                const blob = new Blob([directResult.buffer], { type: mimeType });
                return URL.createObjectURL(blob);
            }
            if (window.__PWA_RESOLVE_FILE__) {
                try {
                    const file = await window.__PWA_RESOLVE_FILE__(resourceId + "/" + normalizedPath);
                    if (file) {
                        const mime = this.getMimeType(normalizedPath);
                        const blob = file.type && file.type !== "application/octet-stream" && file.type !== "" ? file : new Blob([file], { type: mime });
                        return URL.createObjectURL(blob);
                    }
                } catch (e) {}
            }
            if (window.__PWA_DB_STORE__) {
                try {
                    const rawBlob = await window.__PWA_DB_STORE__.get(resourceId + "/" + normalizedPath);
                    if (rawBlob) {
                        const mime = this.getMimeType(normalizedPath) || "application/octet-stream";
                        return URL.createObjectURL(new Blob([rawBlob], { type: mime }));
                    }
                } catch (e) {}
            }
            const stripped = this._stripPrefix(filename);
            const variants = stripped !== filename ? [filename, stripped] : [filename];
            // The path already names the media folder ("Images/big_x.jpg",
            // "media-e/x.png"). Try that path FIRST: one request instead of
            // walking the whole folder variant list, and no 404s for the
            // folders this library does not use. The variant walk stays as
            // the fallback for a path without a folder.
            const candidates = [];
            if (normalizedPath.includes("/")) candidates.push(resourceId + "/" + normalizedPath);
            for (const v of variants) {
                for (const folder of MEDIA_FOLDER_VARIANTS) {
                    const rel = resourceId + "/" + folder + "/" + v;
                    if (!candidates.includes(rel)) candidates.push(rel);
                }
            }
            for (const rel of candidates) {
                // The mime type comes from the file name; the stripped
                // variant has the same extension.
                const v = filename;
                try {
                    let resp = null;
                    if (isAndroid) {
                        try {
                            const plugin = window.Capacitor.Plugins.MingMingZipImporter || window.Capacitor.Plugins.DatabaseZipImporter || window.Capacitor.Plugins.ZipImporter;
                            const result = await plugin.readLocalDbFile({ path: rel });
                            if (result && result.base64) {
                                const bytes = base64StringToBytes(result.base64);
                                if (bytes) resp = new Response(bytes, { status: 200, headers: { "Content-Type": this.getMimeType(v) } });
                            }
                        } catch (_) {}
                    } else if (isTauriAndroid) {
                        try {
                            const bridge = window.MingMingFileSystem;
                            if (bridge && typeof bridge.readFile === 'function') {
                                const raw = bridge.readFile(rel);
                                const parsed = JSON.parse(raw);
                                if (parsed && parsed.data) {
                                    const bytes = base64StringToBytes(parsed.data);
                                    if (bytes) resp = new Response(bytes, { status: 200, headers: { "Content-Type": this.getMimeType(v) } });
                                }
                            }
                        } catch (_) {}
                    } else if (isTauriDesktop) {
                        // The custom protocol serves the file natively: no
                        // IPC round trip and no base64 copy of the whole
                        // image. This is the same path the article reader
                        // uses (local-resource-resolver.js), so the media
                        // folders resolve the same way.
                        resp = await this.fetchProtocolFile(rel);
                        if (null === resp) {
                            // The scheme is not available on this runtime
                            // (it threw) - fall back to the base64 read.
                            try {
                                const result = await rt?.readLocalDbFile?.(rel);
                                const bytes = readResultToBytes(result);
                                if (bytes && bytes.length) {
                                    resp = new Response(bytes, { status: 200, headers: { "Content-Type": this.getMimeType(v) } });
                                }
                            } catch (_) {}
                        }
                    }
                    if (!resp || !resp.ok) {
                        if (!isTauriDesktop) resp = await fetch("/local-databases/" + rel);
                    }
                    if (!resp || !resp.ok && !isAndroid && !isTauriAndroid) {
                        try {
                            const plugin = window.Capacitor.Plugins.MingMingZipImporter || window.Capacitor.Plugins.DatabaseZipImporter || window.Capacitor.Plugins.ZipImporter;
                            const result = await plugin.readLocalDbFile({ path: rel });
                            if (result && result.base64) {
                                const bytes = base64StringToBytes(result.base64);
                                if (bytes) resp = new Response(bytes, { status: 200, headers: { "Content-Type": this.getMimeType(v) } });
                            }
                        } catch (_) {}
                    }
                    if (!resp || !resp.ok && isTauriAndroid) {
                        try {
                            const bridge = window.MingMingFileSystem;
                            if (bridge && typeof bridge.readFile === 'function') {
                                const raw = bridge.readFile(rel);
                                const parsed = JSON.parse(raw);
                                if (parsed && parsed.data) {
                                    const bytes = base64StringToBytes(parsed.data);
                                    if (bytes) resp = new Response(bytes, { status: 200, headers: { "Content-Type": this.getMimeType(v) } });
                                }
                            }
                        } catch (_) {}
                    }
                    if (resp && resp.ok) {
                        const blob = await resp.blob();
                        if (blob.type === "image/gif" && blob.size === 42) continue;
                        const contentType = blob.type === "application/octet-stream" || !blob.type ? this.getMimeType(v) : blob.type;
                        const fixedBlob = contentType !== blob.type ? new Blob([blob], { type: contentType }) : blob;
                        return URL.createObjectURL(fixedBlob);
                    }
                } catch (e) {}
            }
            // Generalized fallback: image not found in current library - try other installed libraries.
            // Handles cross-library refs (e.g. a study-qbank big_*.jpg referenced from qbank content).
            const missKey = resourceId + "::" + filename;
            if (this._missCache?.has(missKey)) return "";
            const otherIds = Object.keys((typeof window !== "undefined" && window.DB_FILE_MAP) || {}).filter(id => id && id !== resourceId);
            for (const otherId of otherIds) {
                const fallbackCandidates = [];
                if (normalizedPath.includes("/")) fallbackCandidates.push(otherId + "/" + normalizedPath);
                for (const v of variants) for (const folder of MEDIA_FOLDER_VARIANTS) {
                    const rel = otherId + "/" + folder + "/" + v;
                    if (!fallbackCandidates.includes(rel)) fallbackCandidates.push(rel);
                }
                for (const rel of fallbackCandidates) {
                    const v = filename;
                    try {
                        let resp = null;
                        if (isTauriDesktop) {
                            resp = await this.fetchProtocolFile(rel);
                            if (null === resp) {
                                try {
                                    const result = await rt?.readLocalDbFile?.(rel);
                                    const bytes = readResultToBytes(result);
                                    if (bytes && bytes.length) resp = new Response(bytes, { status: 200, headers: { "Content-Type": this.getMimeType(v) } });
                                } catch (_) {}
                            }
                        }
                        if (!resp || !resp.ok) {
                            if (!isTauriDesktop) resp = await fetch("/local-databases/" + rel);
                        }
                        if (resp && resp.ok) {
                            const blob = await resp.blob();
                            if (blob.type === "image/gif" && blob.size === 42) continue;
                            const contentType = blob.type === "application/octet-stream" || !blob.type ? this.getMimeType(v) : blob.type;
                            const fixedBlob = contentType !== blob.type ? new Blob([blob], { type: contentType }) : blob;
                            return URL.createObjectURL(fixedBlob);
                        }
                    } catch (_) {}
                }
            }
            if (!this._missCache) this._missCache = new Set();
            if (this._missCache.size < 4000) this._missCache.add(resourceId + "::" + filename);
            return "";
        } catch (error) {
            return logger.error("Failed to load image", {
                dbPath,
                imagePath,
                error
            }), "";
        }
    }
    /**
     * Fetch a local media file through the mingming-local:// custom scheme.
     *
     * Returns the Response (any status - a 404 still means the scheme is
     * working) or null when the scheme is not available at all.
     */
    async fetchProtocolFile(rel) {
        try {
            if (typeof window === "undefined" || !window.__TAURI__) return null;
            const path = String(rel || "").split("/").map(encodeURIComponent).join("/");
            // The URL goes through the patched global fetch, which rewrites
            // the scheme to http://mingming-local.localhost/ on the runtimes
            // where a custom scheme cannot be fetched (WebView2). The literal
            // must not be produced straight into a fetch call - see
            // scripts/tauri-lint.cjs.
            const url = `mingming-local://${path}`;
            const resp = await fetch(url);
            if (!resp) return null;
            const blob = await resp.blob();
            if (!blob || !blob.size) return new Response(null, { status: 404 });
            const type = resp.headers?.get?.("content-type") || "application/octet-stream";
            return new Response(blob, { status: 200, headers: { "Content-Type": type } });
        } catch (_) {
            return null;
        }
    }
    _shouldAttemptFix(filename) {
        if (!filename) return false;
        const lowFile = String(filename).toLowerCase();
        if (UI_ICON_NAMES.has(lowFile)) return false;
        const ext = lowFile.split(".").pop();
        if (!MEDIA_EXTENSIONS.has(ext)) return false;
        return true;
    }
    _stripPrefix(filename) {
        return filename.replace(/^(highresdefault_|hqdefault_|default_|thumbnail_|small_|medium_)/i, "");
    }
    async loadFromIndexedDB(dbPath, imagePath) {
        const resourceId = dbPath.toLowerCase().startsWith("local:") ? dbPath.substring(6) : dbPath;
        let normalizedPath = imagePath.replace(/^\/+/, "");
        try {
            normalizedPath = decodeURIComponent(normalizedPath);
        } catch {}
        normalizedPath.startsWith("media/") || normalizedPath.startsWith("Images/") || normalizedPath.startsWith("media-e/") || normalizedPath.startsWith("media-E/") || normalizedPath.includes("/") || (normalizedPath = `media/${normalizedPath}`);
        const directResult = await resourceManager.getResourceFile(resourceId, normalizedPath);
        if (!directResult) {
            const rawPath = imagePath.replace(/^\/+/, ""), withoutMedia = rawPath.replace(/^media\//, "").replace(/^media-e\//, "").replace(/^media-E\//, ""), withoutImages = rawPath.replace(/^Images\//, "").replace(/^images\//, ""), capitalized = rawPath.replace(/^Images\//, "images/"), lowercased = rawPath.replace(/^images\//, "Images/"), basename = imagePath.split("/").pop() || imagePath, candidates = [ imagePath, rawPath, capitalized, lowercased, withoutMedia, `media/${withoutMedia}`, `media-E/${withoutMedia}`, `media-e/${withoutMedia}`, `Images/${withoutImages}`, `images/${withoutImages}`, `Images/${basename}`, `images/${basename}`, `media/${basename}`, `media-E/${basename}`, `media-e/${basename}`, `${resourceId}/${rawPath}`, `${resourceId}/${capitalized}`, `${resourceId}/${lowercased}`, `${resourceId}/Images/${withoutImages}`, `${resourceId}/images/${withoutImages}`, `${resourceId}/Images/${basename}`, `${resourceId}/media-E/${withoutMedia}`, `${resourceId}/media-e/${withoutMedia}` ];
            for (const candidate of candidates) if (candidate !== normalizedPath) {
                const result = await resourceManager.getResourceFile(resourceId, candidate);
                if (result) {
                    const mimeType = this.getMimeType(candidate), blob = new Blob([ result.buffer ], {
                        type: mimeType
                    });
                    return URL.createObjectURL(blob);
                }
            }
            return "";
        }
        const mimeType = this.getMimeType(normalizedPath), blob = new Blob([ directResult.buffer ], {
            type: mimeType
        });
        return URL.createObjectURL(blob);
    }
    loadFromHTTP(dbPath, imagePath) {
        if (!imagePath || imagePath === "undefined" || imagePath === "null") return "";
        if (dbPath?.toLowerCase().startsWith("local:")) {
            const resourceId = dbPath.substring(6), fileMap = window.DB_FILE_MAP?.[resourceId];
            if (fileMap) {
                const file = imagePath?.replace(/^\/+/, "") || "";
                if (window.__TAURI__) {
                    // Same URL shape as local-resource-resolver.js: the
                    // resource directory is the AUTHORITY, not a
                    // "local-databases/" path segment. With the segment the
                    // Windows/Android rewrite (mingming-local.localhost)
                    // resolves to <root>/local-databases/<dir>/... and 404s.
                    return `mingming-local://${encodeURIComponent(fileMap.dir)}/media/${file}`;
                }
                return `/local-databases/${fileMap.dir}/media/${file}`;
            }
        }
        const segments = dbPath?.replace(/\\/g, "/").split("/") || [], dbIndex = segments.findIndex(s => s.includes("databases"));
        if (-1 !== dbIndex) {
            const dbPathStr = "/" + segments.slice(dbIndex).join("/"), basePath = dbPathStr.substring(0, dbPathStr.lastIndexOf("/"));
            let normalizedPath = imagePath?.replace(/^\/+/, "") || "";
            return normalizedPath.startsWith("media/") || normalizedPath.startsWith("media-E/") || normalizedPath.startsWith("media-e/") || normalizedPath.startsWith("Images/") || (normalizedPath = `media/${normalizedPath}`), 
            `${basePath}/${normalizedPath}`;
        }
        return "";
    }
    getMimeType(filePath) {
        const ext = filePath.split(".").pop()?.toLowerCase();
        return {
            jpg: "image/jpeg",
            jpeg: "image/jpeg",
            png: "image/png",
            gif: "image/gif",
            webp: "image/webp",
            svg: "image/svg+xml",
            bmp: "image/bmp",
            ico: "image/x-icon",
            tiff: "image/tiff",
            tif: "image/tiff",
            avif: "image/avif",
            heic: "image/heic",
            heif: "image/heif",
            mp4: "video/mp4",
            webm: "video/webm",
            ogg: "video/ogg",
            ogv: "video/ogg",
            mov: "video/quicktime",
            avi: "video/x-msvideo",
            mkv: "video/x-matroska",
            m4v: "video/x-m4v",
            mp3: "audio/mpeg",
            wav: "audio/wav",
            oga: "audio/ogg",
            m4a: "audio/mp4",
            flac: "audio/flac"
        }[ext || ""] || "application/octet-stream";
    }
    revokeBlobUrl(url) {
        url.startsWith("blob:") && (URL.revokeObjectURL(url), logger.debug("Blob URL revoked", {
            url
        }));
    }
    clearCache() {
        logger.info("ImageLoader clearCache called via legacy interface");
    }
    getCacheStats() {
        return {
            count: 0,
            urls: []
        };
    }
};

defineProperty(ImageLoader, "instance", {
    enumerable: !0,
    configurable: !0,
    writable: !0,
    value: void 0
});

const imageLoader = ImageLoader.getInstance(), ImageLoaderModule = Object.freeze(Object.defineProperty({
    __proto__: null,
    ImageLoader,
    imageLoader
}, Symbol.toStringTag, {
    value: "Module"
}));

async function processImagesInHtml(html, resourceId, enabled = !0) {
    if (!html || !enabled) return html;
    const imgRegex = /<img([^>]*)src=["']([^"']+)["']([^>]*)>/gi, matches = [];
    let match;
    for (;null !== (match = imgRegex.exec(html)); ) matches.push({
        fullMatch: match[0],
        beforeSrc: match[1],
        src: match[2],
        afterSrc: match[3]
    });
    if (0 === matches.length) return html;
    logger.info("Processing images in HTML", {
        resourceId,
        imageCount: matches.length
    });
    let result = html;
    for (const m of matches) try {
        let src = m.src;
        if (/\/media-e\//i.test(src)) {
            const match = src.match(/\/media-e\//i);
            const extracted = src.substring(match.index + 1);
            src = extracted;
        } else if (/media-e\//i.test(src)) {
            const match = src.match(/media-e\//i);
            const extracted = src.substring(match.index);
            src = extracted;
        } else if (/\/media\//i.test(src)) {
            const match = src.match(/\/media\//i);
            const extracted = src.substring(match.index + 1);
            src = extracted;
        } else if (/media\//i.test(src)) {
            const match = src.match(/media\//i);
            const extracted = src.substring(match.index);
            src = extracted;
        } else {
            const basename = src.split("/").pop() || src;
            src = `media/${basename}`;
        }
        const dbPrefix = `local:${resourceId}`, blobUrl = await imageLoader.loadImage(dbPrefix, src);
        if (blobUrl) {
            const newImg = `<img${m.beforeSrc}src="${blobUrl}"${m.afterSrc}>`;
            result = result.replace(m.fullMatch, newImg);
        }
    } catch (error) {
        logger.debug("Could not load image from local storage", {
            src: m.src,
            error
        });
    }
    const videoRegex = /<video([^>]*)src=["']([^"']+)["']([^>]*)>/gi, videoMatches = [];
    let videoMatch;
    for (;null !== (videoMatch = videoRegex.exec(result)); ) videoMatches.push({
        fullMatch: videoMatch[0],
        beforeSrc: videoMatch[1],
        src: videoMatch[2],
        afterSrc: videoMatch[3]
    });
    for (const m of videoMatches) try {
        let src = m.src;
        if (/\/media-e\//i.test(src)) { const match = src.match(/\/media-e\//i); src = src.substring(match.index + 1); } else if (/media-e\//i.test(src)) { const match = src.match(/media-e\//i); src = src.substring(match.index); } else if (/\/media\//i.test(src)) { const match = src.match(/\/media\//i); src = src.substring(match.index + 1); } else if (/media\//i.test(src)) { const match = src.match(/media\//i); src = src.substring(match.index); } else {
            const basename = src.split("/").pop() || src;
            src = `media/${basename}`;
        }
        const dbPrefix = `local:${resourceId}`, blobUrl = await imageLoader.loadImage(dbPrefix, src);
        if (blobUrl) {
            const filename = m.src.split("/").pop() || "", newVideo = `<video${m.beforeSrc}src="${blobUrl}"${m.afterSrc} data-filename="${filename}">`;
            result = result.replace(m.fullMatch, newVideo);
        }
    } catch (error) {
        logger.debug("Could not load video from local storage", {
            src: m.src,
            error
        });
    }
    return result;
}

async function interceptImagesInElement(element, resourceId, enabled = !0) {
    if (!enabled) return;
    const allImages = element.querySelectorAll("img"), unprocessedImages = Array.from(allImages).filter(img => {
        const dataSrc = img.getAttribute("data-src"), dataLocalSrc = img.getAttribute("data-local-src"), src = img.getAttribute("src") || "";
        return (dataSrc || dataLocalSrc) && !src.startsWith("blob:");
    });
    logger.debug("[ImageInterceptor] Starting image interception", {
        resourceId,
        imageCount: allImages.length,
        unprocessedCount: unprocessedImages.length,
        elementTag: element.tagName,
        elementClass: element.className
    });
    for (const img of Array.from(allImages)) if (!img.getAttribute("data-no-intercept")) try {
        const dataLocalSrc = img.getAttribute("data-local-src"), dataSrc = img.getAttribute("data-src");
        let originalSrc = dataLocalSrc || dataSrc || img.getAttribute("src");
        if (!originalSrc || "media-e/" === originalSrc || "media/" === originalSrc) {
            // Study-qbank format: <span class="api" data-type="image" data-source="../Images/big_*.jpg"><img src=""></span>
            // Also accept data-source on the img itself. Only take values that look like local media paths.
            const ds = img.getAttribute("data-source") || img.closest("[data-source]")?.getAttribute("data-source") || "";
            if (ds && !/^https?:/i.test(ds) && /\.(jpe?g|png|gif|webp|svg|bmp|ico|tiff?|avif|heic|heif|mp4|webm|mov|m4v|mp3|wav|ogg|m4a)(\?|#|$)/i.test(ds)) {
                originalSrc = ds;
            }
        }
        const allAttributes = {};
        for (let i = 0; i < img.attributes.length; i++) {
            const attr = img.attributes[i];
            allAttributes[attr.name] = attr.value;
        }
        logger.debug("[ImageInterceptor] Processing image", {
            originalSrc,
            alt: img.alt,
            allAttributes,
            outerHTML: img.outerHTML.substring(0, 200)
        });
        if (!originalSrc || "media-e/" === originalSrc || "media/" === originalSrc) {
            img.style.display = "none", img.dataset.imageValid = "false";
            continue;
        }
        if (originalSrc.startsWith("blob:")) continue;
        if (originalSrc.startsWith("http://") || originalSrc.startsWith("https://")) {
            if (!originalSrc.startsWith("https://localhost/") && !originalSrc.startsWith("http://localhost/")) continue;
            try {
                originalSrc = new URL(originalSrc).pathname;
            } catch {
                continue;
            }
        }

        let normalizedPath = originalSrc, dbPrefix = `local:${resourceId}`;
        if (originalSrc.startsWith("local:")) {
            const localMatch = originalSrc.match(/^local:([^/]+)\/(.+)$/);
            if (!localMatch) {
                logger.warn("Invalid local: URL format", {
                    originalSrc
                });
                continue;
            }
            dbPrefix = `local:${localMatch[1]}`, normalizedPath = localMatch[2];
        } else if (/\/media-e\//i.test(normalizedPath)) {
            const match = normalizedPath.match(/\/media-e\//i);
            const extracted = normalizedPath.substring(match.index + 1);
            normalizedPath = extracted;
        } else if (/media-e\//i.test(normalizedPath)) {
            const match = normalizedPath.match(/media-e\//i);
            const extracted = normalizedPath.substring(match.index);
            normalizedPath = extracted;
        } else if (/\/media\//i.test(normalizedPath)) {
            const match = normalizedPath.match(/\/media\//i);
            const extracted = normalizedPath.substring(match.index + 1);
            normalizedPath = extracted;
        } else if (/media\//i.test(normalizedPath)) {
            const match = normalizedPath.match(/media\//i);
            const extracted = normalizedPath.substring(match.index);
            normalizedPath = extracted;
        } else if (/\/images\//i.test(normalizedPath)) {
            const match = normalizedPath.match(/\/images\//i);
            const extracted = normalizedPath.substring(match.index + 1);
            normalizedPath = extracted;
        } else if (/images\//i.test(normalizedPath)) {
            const match = normalizedPath.match(/images\//i);
            const extracted = normalizedPath.substring(match.index);
            normalizedPath = extracted;
        } else if (/\/base\//i.test(normalizedPath)) {
            const match = normalizedPath.match(/\/base\//i);
            const extracted = normalizedPath.substring(match.index + 1);
            normalizedPath = extracted;
        } else if (/base\//i.test(normalizedPath)) {
            const match = normalizedPath.match(/base\//i);
            const extracted = normalizedPath.substring(match.index);
            normalizedPath = extracted;
        } else {
            const basename = normalizedPath.split("/").pop() || normalizedPath;
            normalizedPath = `media/${basename}`;
        }
        const pathSegments = normalizedPath.split("/"), filename = pathSegments[pathSegments.length - 1];
        if (!filename || "" === filename.trim() || !filename.includes(".")) {
            img.style.display = "none", img.dataset.imageValid = "false";
            continue;
        }
        const cacheKey = `${dbPrefix}:${normalizedPath}`, cachedUrl = imageCacheService.getCachedImage(cacheKey);
        if (cachedUrl) {
            img.setAttribute("loading", "lazy"), img.setAttribute("decoding", "async"), img.src = cachedUrl;
            continue;
        }
        const blobUrl = await imageLoader.loadImage(dbPrefix, normalizedPath);
        blobUrl ? (logger.debug("[ImageInterceptor] Image loaded successfully", {
            originalSrc,
            blobUrl: blobUrl.substring(0, 50) + "...",
            imagePath: normalizedPath
        }), imageCacheService.cacheImage(cacheKey, blobUrl), img.setAttribute("loading", "lazy"), img.setAttribute("decoding", "async"), 
        img.dataset.imageValid = "true", img.removeAttribute("data-src"), dataLocalSrc && img.removeAttribute("data-local-src"), 
        img.onerror = () => {
            img.style.display = "none", img.dataset.imageValid = "false", img.alt = "Image not available";
        }, img.src = blobUrl) : (img.style.display = "none", img.dataset.imageValid = "false", img.alt = "Image not available");
    } catch (error) {
        img.style.display = "none", img.dataset.imageValid = "false";
    }
    const videos = element.querySelectorAll("video");
    for (const video of Array.from(videos)) try {
        const src = video.getAttribute("src");
        if (src && !src.startsWith("blob:") && !src.startsWith("http")) {
            const filename = src.split("/").pop() || "", blobUrl = await loadMediaFromLocal(src, resourceId);
            blobUrl && (video.src = blobUrl, video.dataset.filename = filename);
        }
        const sources = video.querySelectorAll("source");
        for (const source of Array.from(sources)) {
            const src = source.getAttribute("src");
            if (src && !src.startsWith("blob:") && !src.startsWith("http")) {
                const blobUrl = await loadMediaFromLocal(src, resourceId);
                blobUrl && (source.src = blobUrl);
            }
        }
        video.querySelectorAll("source").length > 0 && video.load();
    } catch (error) {
        logger.debug("[ImageInterceptor] Could not intercept video", {
            error
        });
    }
    const audios = element.querySelectorAll("audio");
    for (const audio of Array.from(audios)) try {
        const src = audio.getAttribute("src");
        if (src && !src.startsWith("blob:") && !src.startsWith("http")) {
            const blobUrl = await loadMediaFromLocal(src, resourceId);
            blobUrl && (audio.src = blobUrl);
        }
        const sources = audio.querySelectorAll("source");
        for (const source of Array.from(sources)) {
            const src = source.getAttribute("src");
            if (src && !src.startsWith("blob:") && !src.startsWith("http")) {
                const blobUrl = await loadMediaFromLocal(src, resourceId);
                blobUrl && (source.src = blobUrl);
            }
        }
        audio.querySelectorAll("source").length > 0 && audio.load();
    } catch (error) {
        logger.debug("[ImageInterceptor] Could not intercept audio", {
            error
        });
    }
    logger.debug("[ImageInterceptor] Image interception complete", {
        resourceId,
        totalImages: allImages.length,
        totalVideos: videos.length,
        totalAudios: audios.length
    });
}

async function loadMediaFromLocal(src, resourceId) {
    try {
        let normalizedPath = src;
        if (/\/media-e\//i.test(normalizedPath)) { const match = normalizedPath.match(/\/media-e\//i); normalizedPath = normalizedPath.substring(match.index + 1); } else if (/media-e\//i.test(normalizedPath)) { const match = normalizedPath.match(/media-e\//i); normalizedPath = normalizedPath.substring(match.index); } else if (/\/media\//i.test(normalizedPath)) { const match = normalizedPath.match(/\/media\//i); normalizedPath = normalizedPath.substring(match.index + 1); } else if (/media\//i.test(normalizedPath)) { const match = normalizedPath.match(/media\//i); normalizedPath = normalizedPath.substring(match.index); } else if (/\/images\//i.test(normalizedPath)) { const match = normalizedPath.match(/\/images\//i); normalizedPath = normalizedPath.substring(match.index + 1); } else if (/images\//i.test(normalizedPath)) { const match = normalizedPath.match(/images\//i); normalizedPath = normalizedPath.substring(match.index); } else {
            const basename = normalizedPath.split("/").pop() || normalizedPath;
            normalizedPath = `media/${basename}`;
        }
        const dbPrefix = `local:${resourceId}`;
        return await imageLoader.loadImage(dbPrefix, normalizedPath) || null;
    } catch (error) {
        return logger.debug("[ImageInterceptor] Could not load media from local", {
            src,
            resourceId,
            error
        }), null;
    }
}

const ImageUtils = Object.freeze(Object.defineProperty({
    __proto__: null,
    cleanupBlobUrls: function(html) {
        const urls = html.match(/blob:[^"']+/g);
        urls && urls.forEach(url => {
            try {
                imageLoader.revokeBlobUrl(url);
            } catch {}
        });
    },
    interceptImagesInElement,
    loadMediaFromLocal,
    processImagesInHtml
}, Symbol.toStringTag, {
    value: "Module"
}));

export { ImageLoaderModule, imageLoader, ImageUtils, interceptImagesInElement, loadMediaFromLocal, processImagesInHtml };
