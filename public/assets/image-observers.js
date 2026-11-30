// ----------------------------------------------------------------
// image-observers.js — DOM-level image recovery for PWA/Electron
// ----------------------------------------------------------------
// Installs error handler, MutationObserver, periodic scanner, and CSS
// for local question images. Delegates resolution to imageInterceptor.js
// (loadImage with PWA FSA, Android native, variant scanning).
//
// Exports: none (IIFE)
// Imports: imageInterceptor.js (via dynamic import, module already cached)
// Used by: index.html (loaded after bundle)
// ----------------------------------------------------------------
(function() {
    console.log("[image-observers] initializing...");
    var UI_ICON_NAMES = new Set(["settings.svg","settings.png","gear.svg","icon.svg","logo.svg","hammer.png","hammer 2.png"]);
    var IMAGE_EXTENSIONS = new Set(["jpg","jpeg","png","gif","webp","svg","bmp","ico","tiff","tif","avif","heic","heif"]);
    var imageLoaderInstance = null;

    function shouldAttemptFix(src, filename) {
        if (!filename) return false;
        var lowFile = String(filename).toLowerCase();
        if (UI_ICON_NAMES.has(lowFile)) return false;
        var lowSrc = String(src || "").toLowerCase();
        if (lowSrc.includes("/icons/") || lowSrc.includes("/assets/")) return false;
        var ext = lowFile.split(".").pop();
        if (!IMAGE_EXTENSIONS.has(ext)) return false;
        return true;
    }

    function getActiveQBank() {
        if (window.__activeResourceId) return window.__activeResourceId;
        var url = window.location.href;
        var pMatch = url.match(/\/qbank\/([^/?#]+)/i);
        if (pMatch) return pMatch[1];
        var hMatch = window.location.hash.match(/\/qbank\/([^/?#]+)/i);
        if (hMatch) return hMatch[1];
        try {
            var raw = (window.__MM_USER_DATA__ && window.__MM_USER_DATA__.get("qbank_session_cache_anonymous")) || localStorage.getItem("qbank_session_cache_anonymous") || "{}";
            var sessions = JSON.parse(raw);
            for (var id in sessions) {
                if (sessions[id].is_active) return sessions[id].question_bank;
            }
        } catch (e) {}
        return null;
    }

    function getResourceIdFromPath(value) {
        try {
            var raw = String(value || "");
            if (!raw) return null;
            var normalized = raw.toLowerCase();
            var marker = "/local-databases/";
            var idx = normalized.indexOf(marker);
            if (idx === -1) return null;
            var rest = raw.slice(idx + marker.length);
            return rest.split("/")[0] || null;
        } catch (_) { return null; }
    }

    async function fixImageElement(img, resourceId) {
        if (img.dataset.fixed) return;
        var fallbackSrc = img.dataset.originalSrc || "";
        var src = fallbackSrc || img.getAttribute("src") || img.getAttribute("data-src") || img.getAttribute("data-local-src") || "";
        if (!src || src === "undefined" || src === "null" || src.startsWith("blob:") || src.startsWith("data:")) return;
        delete img.dataset.originalSrc;
        var filename = src.split("/").pop();
        if (!filename || filename === "undefined" || filename === "null") return;
        if (!shouldAttemptFix(src, filename)) {
            if (fallbackSrc && img.src !== fallbackSrc) img.src = fallbackSrc;
            return;
        }
        var qbank = resourceId || getResourceIdFromPath(src) || getActiveQBank();
        if (!qbank) {
            if (fallbackSrc && img.src !== fallbackSrc) img.src = fallbackSrc;
            return;
        }
        var normalizedPath = src;
        try {
            if (/\/media-e\//i.test(src)) { var m = src.match(/\/media-e\//i); normalizedPath = src.substring(m.index + 1); }
            else if (/media-e\//i.test(src)) { var m = src.match(/media-e\//i); normalizedPath = src.substring(m.index); }
            else if (/\/media\//i.test(src)) { var m = src.match(/\/media\//i); normalizedPath = src.substring(m.index + 1); }
            else if (/media\//i.test(src)) { var m = src.match(/media\//i); normalizedPath = src.substring(m.index); }
            else if (/\/images\//i.test(src)) { var m = src.match(/\/images\//i); normalizedPath = src.substring(m.index + 1); }
            else if (/images\//i.test(src)) { var m = src.match(/images\//i); normalizedPath = src.substring(m.index); }
            else if (/\/base\//i.test(src)) { var m = src.match(/\/base\//i); normalizedPath = src.substring(m.index + 1); }
            else if (/base\//i.test(src)) { var m = src.match(/base\//i); normalizedPath = src.substring(m.index); }
            else { normalizedPath = "media/" + filename; }
        } catch (_) {}
        if (!imageLoaderInstance) {
            if (fallbackSrc && img.src !== fallbackSrc) img.src = fallbackSrc;
            return;
        }
        var blobUrl = await imageLoaderInstance.loadImage("local:" + qbank, normalizedPath);
        if (blobUrl) {
            console.log("[image-observers] Fixed:", filename);
            img.dataset.fixed = "true";
            img.dataset.imageValid = "true";
            img.src = blobUrl;
            img.style.display = "";
            img.onerror = null;
        } else {
            img.dataset.failed = "true";
            img.style.display = "none";
        }
    }

    function installDOMFallback() {
        window.addEventListener("error", async function(e) {
            if (e.target.tagName !== "IMG") return;
            var img = e.target;
            if (img.dataset.fixed || img.getAttribute("data-no-intercept")) return;
            var currentSrc = img.src || "";
            if (!currentSrc || currentSrc === "undefined" || currentSrc.startsWith("blob:") || currentSrc.startsWith("data:")) return;
            var pathname = "";
            try { pathname = new URL(img.src).pathname; } catch (e) { pathname = img.src; }
            var filename = pathname.split("/").pop();
            if (!filename || filename === "undefined" || filename === "null") return;
            if (!shouldAttemptFix(pathname, filename)) return;
            var targetQBank = getActiveQBank();
            if (!targetQBank && pathname.includes("/local-databases/")) {
                var match = pathname.match(/\/local-databases\/([^/]+)/);
                if (match) targetQBank = match[1];
            }
            if (!targetQBank) targetQBank = getResourceIdFromPath(pathname);
            if (targetQBank) await fixImageElement(img, targetQBank);
        }, true);
        console.log("[image-observers] DOM fallback installed.");
    }

    var observer = null;
    function installMutationObserver() {
        if (observer) observer.disconnect();
        var target = document.body || document.documentElement || document.querySelector("#root");
        if (!target) {
            if (document.readyState === "loading") {
                document.addEventListener("DOMContentLoaded", installMutationObserver);
            } else {
                setTimeout(installMutationObserver, 500);
            }
            return;
        }
        var placeholder = "data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7";
        observer = new MutationObserver(function(mutations) {
            for (var m = 0; m < mutations.length; m++) {
                var mutation = mutations[m];
                for (var n = 0; n < mutation.addedNodes.length; n++) {
                    var node = mutation.addedNodes[n];
                    if (node.nodeType === 1) {
                        if (node.tagName === "IMG") {
                            if (!node.getAttribute("data-no-intercept")) {
                                var origSrc = node.getAttribute("src") || "";
                                if (origSrc && !origSrc.startsWith("blob:") && !origSrc.startsWith("data:")) {
                                    node.dataset.originalSrc = origSrc;
                                    node.src = placeholder;
                                }
                                fixImageElement(node);
                            }
                        }
                        if (node.querySelectorAll) {
                            var imgs = node.querySelectorAll("img:not([data-no-intercept])");
                            for (var i = 0; i < imgs.length; i++) {
                                var img = imgs[i];
                                var src = img.getAttribute("src") || "";
                                if (!src.startsWith("blob:") && !src.startsWith("data:")) {
                                    img.dataset.originalSrc = src;
                                    img.src = placeholder;
                                    fixImageElement(img);
                                }
                            }
                        }
                    }
                }
            }
        });
        observer.observe(target, { childList: true, subtree: true });
        console.log("[image-observers] MutationObserver installed.");
    }

    function installPeriodicScanner() {
        var scanCount = 0;
        var scanner = setInterval(function() {
            var imgs = document.querySelectorAll("img[data-imageValid='false'], img[style*='display: none'], img[data-failed='true']");
            for (var i = 0; i < imgs.length; i++) {
                var img = imgs[i];
                delete img.dataset.fixed;
                delete img.dataset.failed;
                fixImageElement(img);
            }
            scanCount++;
            if (scanCount >= 30) clearInterval(scanner);
        }, 2000);
        console.log("[image-observers] Periodic scanner installed.");
    }

    function injectImageStyles() {
        var style = document.createElement("style");
        style.textContent = "\n      .question-content img, .uworld-question-content img, .uworld-explanation-content img,\n      .uworld-answer-content img, .nbme-question-content img, .nbme-explanation-content img,\n      .amboss-question-content img, .explanation-content img,\n      .quiz-question img, .quiz-explanation img {\n        max-width: min(100%, 500px) !important;\n        height: auto !important;\n        display: block !important;\n        margin: 16px auto !important;\n        border-radius: 8px !important;\n        cursor: zoom-in !important;\n        box-shadow: 0 2px 8px rgba(0,0,0,0.15) !important;\n        transition: transform 0.2s ease, box-shadow 0.2s ease !important;\n      }\n      .question-content img:hover, .quiz-question img:hover,\n      .uworld-question-content img:hover, .nbme-question-content img:hover {\n        transform: scale(1.02) !important;\n        box-shadow: 0 4px 16px rgba(0,0,0,0.25) !important;\n      }\n      img[data-fixed='true'] {\n        border: 2px solid rgba(66, 153, 225, 0.3) !important;\n      }\n    ";
        document.head.appendChild(style);
    }

    async function init() {
        try {
            var mod = await import("./imageInterceptor.js");
            for (var key in mod) {
                var val = mod[key];
                if (val && typeof val.loadImage === "function") { imageLoaderInstance = val; break; }
                if (val && typeof val === "object") {
                    for (var subKey in val) {
                        try {
                            if (val[subKey] && typeof val[subKey].loadImage === "function") { imageLoaderInstance = val[subKey]; break; }
                        } catch (e) {}
                    }
                }
                if (imageLoaderInstance) break;
            }
        } catch (e) { console.error("[image-observers] Failed to load imageInterceptor:", e); }
        injectImageStyles();
        installDOMFallback();
        installMutationObserver();
        installPeriodicScanner();
        console.log("[image-observers] ready.");
    }

    init().catch(console.error);
})();
