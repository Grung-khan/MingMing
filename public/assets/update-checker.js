// update-checker.js — startup app update check against GitHub Releases.
// Shows a modal with changelog + Download now / Ask later. No caching.
// Storage keys live in constants.js (LS_KEYS) like every other app key.

import { LS_KEYS } from "./constants.js";

(function () {
  "use strict";

  const RELEASE_API = "https://api.github.com/repos/Grung-khan/MingMing-releases/releases/latest";
  // "Ask later" suppresses the auto check for the rest of the calendar day.
  // There is deliberately NO cross-day fetch cooldown: every app launch checks
  // once, unless the user already deferred the prompt today.

  function escapeHtml(s) {
    return String(s == null ? "" : s)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function todayKey() {
    const d = new Date();
    return d.getFullYear() + "-" + (d.getMonth() + 1) + "-" + d.getDate();
  }

  function deferredToday() {
    try { return localStorage.getItem(LS_KEYS.UPDATE_LAST_PROMPT_DATE) === todayKey(); } catch (_) { return false; }
  }

  function markDeferredToday() {
    try { localStorage.setItem(LS_KEYS.UPDATE_LAST_PROMPT_DATE, todayKey()); } catch (_) {}
  }

  function getCurrentVersion() {
    const raw = (window.__APP_VERSION__ || "").trim();
    if (!raw) return "";
    return raw.split("-")[0].replace(/^v/i, "");
  }

  function parseVersion(v) {
    return String(v || "")
      .replace(/^v/i, "")
      .split("-")[0]
      .split(".")
      .map(function (x) { return parseInt(x, 10) || 0; });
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

  function pickAsset(assets) {
    if (!Array.isArray(assets) || !assets.length) return null;
    const ua = (navigator.userAgent || "").toLowerCase();
    let m = null;
    if (ua.includes("android")) m = assets.find(function (a) { return /\.apk$/i.test(a.name); });
    else if (ua.includes("windows")) m = assets.find(function (a) { return /setup\.exe$/i.test(a.name); }) || assets.find(function (a) { return /\.exe$/i.test(a.name); });
    else if (ua.includes("linux")) m = assets.find(function (a) { return /\.deb$/i.test(a.name); }) || assets.find(function (a) { return /\.rpm$/i.test(a.name); });
    return m ? m.browser_download_url : null;
  }

  async function fetchLatest() {
    const controller = typeof AbortController !== "undefined" ? new AbortController() : null;
    const timer = controller ? setTimeout(function () { controller.abort(); }, 8000) : null;
    try {
      const res = await fetch(RELEASE_API, {
        headers: { Accept: "application/vnd.github+json" },
        signal: controller ? controller.signal : undefined
      });
      if (!res || !res.ok) return null;
      const data = await res.json();
      if (!data || !data.tag_name) return null;
      return {
        version: String(data.tag_name).replace(/^v/i, ""),
        tag: data.tag_name,
        body: data.body || "",
        assets: Array.isArray(data.assets) ? data.assets : [],
        htmlUrl: data.html_url || ""
      };
    } catch (e) {
      return null;
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  function closeOverlay() {
    const el = document.getElementById("mm-update-modal");
    if (el) el.remove();
  }

  function showUpdateModal(latest, current) {
    closeOverlay();
    // Styling lives in mm-ui-legacy.css: the theme safety net rewrites inline
    // theme-variable backgrounds to transparent, which made the card
    // see-through. Class-based surfaces stay solid.
    const overlay = document.createElement("div");
    overlay.id = "mm-update-modal";
    overlay.className = "mm-update-overlay";

    const card = document.createElement("div");
    card.className = "mm-update-card";

    const assetUrl = pickAsset(latest.assets);
    const downloadUrl = assetUrl || latest.htmlUrl;

    card.innerHTML = `
      <div class="mm-update-head">
        <div class="mm-update-icon">
          <svg xmlns="http://www.w3.org/2000/svg" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>
        </div>
        <div>
          <h2 class="mm-update-title">Update available</h2>
          <p class="mm-update-sub">v${escapeHtml(latest.version)} — you're on v${escapeHtml(current)}</p>
        </div>
      </div>
      <div class="mm-update-notes">${escapeHtml(latest.body || "See the release page for details.")}</div>
      <div class="mm-update-actions">
        <button id="mm-update-later" class="mm-update-btn mm-update-btn--later">Ask later</button>
        <button id="mm-update-now" class="mm-update-btn mm-update-btn--now">Download now</button>
      </div>
    `;

    overlay.appendChild(card);
    document.body.appendChild(overlay);

    document.getElementById("mm-update-now").onclick = async function () {
      try {
        if (window.__TAURI__ && window.__TAURI__.core && typeof window.__TAURI__.core.invoke === "function") {
          await window.__TAURI__.core.invoke("open_external_url", { url: downloadUrl });
        } else {
          window.open(downloadUrl, "_blank");
        }
      } catch (e) {
        try { window.open(downloadUrl, "_blank"); } catch (_) {}
      }
      markDeferredToday();
      closeOverlay();
    };

    document.getElementById("mm-update-later").onclick = function () {
      markDeferredToday();
      closeOverlay();
    };

    overlay.addEventListener("click", function (e) {
      if (e.target === overlay) {
        markDeferredToday();
        closeOverlay();
      }
    });
  }

  function showToast(msg) {
    try {
      // Prefer app toast if available
      if (window.toastApi && typeof window.toastApi.show === "function") {
        window.toastApi.show(msg);
        return;
      }
    } catch (_) {}
    // Fallback: transient banner
    const el = document.createElement("div");
    el.textContent = msg;
    el.style.cssText = "position:fixed;bottom:20px;left:50%;transform:translateX(-50%);background:#1e293b;color:#fff;padding:10px 16px;border-radius:8px;z-index:9999;font-size:13px;box-shadow:0 4px 20px rgba(0,0,0,.4);";
    document.body.appendChild(el);
    setTimeout(function () { el.remove(); }, 3000);
  }

  async function checkForUpdates(opts) {
    opts = opts || {};
    const manual = !!opts.manual;
    // Web/PWA: native release assets (.exe/.deb/.apk) are not the right
    // update path. The PWA ships a static version.json and reloads in place.
    if (!window.__TAURI__) {
      const pwa = window.__MM_PWA_UPDATE__;
      if (pwa) {
        const info = await pwa.checkPwaUpdate();
        if (info && info.available) pwa.showPwaUpdateBanner(info);
        else if (manual) showToast(info ? "Web app is up to date (v" + info.current + ")." : "Couldn't check for a web update right now.");
        return;
      }
      if (manual) showToast("Web updater is not available in this build.");
      return;
    }
    const current = getCurrentVersion();
    if (!current || current === "dev") {
      if (manual) showToast("Unable to determine current version.");
      return;
    }

    // Every launch checks for a new release. The only thing that suppresses
    // the startup check is the user choosing "Ask later" earlier the same day;
    // the date key rolls over at midnight, so the next day checks again.
    // A manual check always runs.
    if (!manual && deferredToday()) return;

    const latest = await fetchLatest();

    if (!latest) {
      if (manual) showToast("Couldn't check for updates right now. Please try again later.");
      return;
    }

    if (!isNewer(latest.version, current)) {
      if (manual) showToast("You're up to date (v" + current + ").");
      return;
    }

    showUpdateModal(latest, current);
  }

  function autoStart() {
    if (!window.__TAURI__) return; // web/PWA handled by pwa-update.js
    try {
      const auto = localStorage.getItem(LS_KEYS.UPDATE_AUTO_CHECK);
      if (auto === "false") return;
    } catch (_) {}
    setTimeout(function () { checkForUpdates({ manual: false }); }, 4000);
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", autoStart);
  } else {
    autoStart();
  }

  // Public API
  window.checkForUpdates = function (manual) { return checkForUpdates({ manual: manual !== false }); };
  window.__MM_UPDATE__ = { checkForUpdates: checkForUpdates };
})();
