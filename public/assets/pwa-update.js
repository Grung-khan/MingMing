// pwa-update.js — voluntary web/PWA update + hard reload.
// ----------------------------------------------------------------
// Native builds update through update-checker.js (GitHub Releases). The PWA
// is a static site: build:pwa writes version.json beside index.html. We check
// it (cache-busted, no-store) and, when the deployed core version is newer
// than window.__APP_VERSION__, offer a reload. The reload clears SW caches
// and unregisters old service workers so the fresh shell is fetched.
//
// Everything here is opt-in: a user clicks "Update now". No forced reload.

import { LS_KEYS } from "./constants.js";

const VERSION_URL = "./version.json";

function parseVersion(v) {
    return String(v || "")
        .replace(/^v/i, "")
        .split("-")[0]
        .split(".")
        .map((x) => parseInt(x, 10) || 0);
}

function isNewer(latest, current) {
    const a = parseVersion(latest);
    const b = parseVersion(current);
    const n = Math.max(a.length, b.length);
    for (let i = 0; i < n; i++) {
        const x = a[i] || 0;
        const y = b[i] || 0;
        if (x > y) return true;
        if (x < y) return false;
    }
    return false;
}

export function currentPwaVersion() {
    return String(window.__APP_VERSION__ || "").trim().replace(/^v/i, "");
}

// Returns { available, current, latest, builtAt } or null when the check
// cannot be performed (native build / offline / no manifest).
export async function checkPwaUpdate() {
    if (window.__TAURI__) return null;
    const current = currentPwaVersion();
    if (!current) return null;
    try {
        const res = await fetch(`${VERSION_URL}?v=${Date.now()}`, { cache: "no-store" });
        if (!res.ok) return null;
        const info = await res.json();
        const latest = String(info.version || info.coreVersion || "").replace(/^v/i, "");
        if (!latest) return null;
        return {
            available: isNewer(latest, current),
            current,
            latest,
            builtAt: info.builtAt || null,
        };
    } catch (_) {
        return null;
    }
}

function dismissedVersion() {
    try { return localStorage.getItem(LS_KEYS.PWA_UPDATE_DISMISSED) || ""; } catch (_) { return ""; }
}

function dismissVersion(v) {
    try { localStorage.setItem(LS_KEYS.PWA_UPDATE_DISMISSED, v); } catch (_) {}
}

// Hard reload: drop SW registrations + all caches so the new precache is
// fetched, then navigate to the same URL with a cache-busting query param.
export async function applyPwaUpdate() {
    try {
        const regs = await navigator.serviceWorker.getRegistrations();
        await Promise.all(regs.map((r) => r.unregister().catch(() => {})));
    } catch (_) {}
    try {
        const keys = await caches.keys();
        await Promise.all(keys.map((k) => caches.delete(k).catch(() => {})));
    } catch (_) {}
    const url = new URL(window.location.href);
    url.searchParams.set("__mm_update", String(Date.now()));
    window.location.replace(url.toString());
}

function removeBanner() {
    const el = document.getElementById("mm-pwa-update-banner");
    if (el) el.remove();
}

export function showPwaUpdateBanner(info) {
    if (!info || !info.available) return;
    if (dismissedVersion() === info.latest) return;
    removeBanner();
    const banner = document.createElement("div");
    banner.id = "mm-pwa-update-banner";
    banner.className = "mm-pwa-update-banner";
    banner.innerHTML =
        '<span class="mm-pwa-update-text">New version available (v<span class="mm-pwa-update-ver"></span>) — reload to update.</span>' +
        '<button type="button" class="mm-pwa-update-btn" data-act="update">Update now</button>' +
        '<button type="button" class="mm-pwa-update-later" data-act="later">Later</button>';
    banner.querySelector(".mm-pwa-update-ver").textContent = info.latest;
    banner.querySelector('[data-act="update"]').addEventListener("click", () => { applyPwaUpdate(); });
    banner.querySelector('[data-act="later"]').addEventListener("click", () => {
        dismissVersion(info.latest);
        removeBanner();
    });
    document.body.appendChild(banner);
}

let autoStarted = false;
export function autoStartPwaUpdateCheck() {
    if (autoStarted || window.__TAURI__) return;
    autoStarted = true;
    setTimeout(async () => {
        const info = await checkPwaUpdate();
        if (info && info.available) showPwaUpdateBanner(info);
    }, 6000);
}

if (typeof window !== "undefined") {
    window.__MM_PWA_UPDATE__ = {
        checkPwaUpdate,
        showPwaUpdateBanner,
        applyPwaUpdate,
        currentPwaVersion,
    };
}

if (typeof window !== "undefined" && !window.__TAURI__) {
    if (document.readyState === "loading") {
        document.addEventListener("DOMContentLoaded", autoStartPwaUpdateCheck, { once: true });
    } else {
        autoStartPwaUpdateCheck();
    }
}
