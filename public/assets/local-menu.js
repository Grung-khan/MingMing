// ----------------------------------------------------------------
// local-menu.js — Lightweight local settings drawer for offline build
// ----------------------------------------------------------------
// Hooks the existing three-bars header button and writes the same
// localStorage values the bundled app reads. Provides theme selection
// and AI API key configuration in a slide-out drawer.
//
// Exports: none (IIFE)
// Imports: none (standalone)
// Used by: index.html
// ----------------------------------------------------------------
(function() {
    "use strict";
    const MENU_ID = "mingming-local-menu-root";
    const THEMES = [ [ "light", "Light" ], [ "dark", "Dark" ], [ "surgical-scrub", "Surgical Scrub" ], [ "champion-gold", "Champion Gold" ] ];
    function readJSON(key, fallback) {
        try {
            const value = localStorage.getItem(key);
            return value ? JSON.parse(value) : fallback;
        } catch (_) {
            return fallback;
        }
    }
    function writeJSON(key, value) {
        localStorage.setItem(key, JSON.stringify(value));
    }
    function getAiSettings() {
        return readJSON("MM_ai_settings", {
            enabled: false,
            apiKey: "",
            additionalApiKeys: []
        });
    }
    function setGeminiKey(apiKey) {
        const settings = getAiSettings();
        writeJSON("MM_ai_settings", {
            ...settings,
            enabled: apiKey.trim().length > 10,
            apiKey: apiKey.trim(),
            additionalApiKeys: Array.isArray(settings.additionalApiKeys) ? settings.additionalApiKeys : []
        });
    }
    function setTheme(theme) {
        localStorage.setItem("MM_theme", theme);
        localStorage.setItem("mingming_theme", theme);
        document.documentElement.setAttribute("data-theme", theme);
        window.dispatchEvent(new StorageEvent("storage", {
            key: "MM_theme",
            newValue: theme
        }));
    }
    function refreshLocalDatabases(statusEl) {
        try {
            localStorage.removeItem("mingming_qbank_metadata_cache");
            localStorage.removeItem("MM_resource_catalog_cache");
            for (const key of Object.keys(localStorage)) {
                if (key.startsWith("resource_catalog_cache_")) localStorage.removeItem(key);
            }
        } catch (_) {}
        statusEl.textContent = "Refreshing local database index...";
        window.dispatchEvent(new CustomEvent("mingming-local-databases-refresh"));
        setTimeout(() => window.location.reload(), 400);
    }
    function closeMenu() {
        const root = document.getElementById(MENU_ID);
        if (root) root.remove();
    }
    function renderMenu() {
        closeMenu();
        const currentTheme = localStorage.getItem("MM_theme") || document.documentElement.getAttribute("data-theme") || "light";
        const ai = getAiSettings();
        const root = document.createElement("div");
        root.id = MENU_ID;
        root.innerHTML = `\n      <div class="mm-menu-backdrop" data-close-menu></div>\n      <aside class="mm-menu-panel" role="dialog" aria-modal="true" aria-label="MingMing menu">\n        <div class="mm-menu-header">\n          <div>\n            <div class="mm-menu-title">MingMing Menu</div>\n            <div class="mm-menu-subtitle">Local app settings</div>\n          </div>\n          <button type="button" class="mm-icon-button" data-close-menu aria-label="Close menu">x</button>\n        </div>\n\n        <div class="mm-menu-section">\n          <label class="mm-label" for="mm-theme-select">Theme</label>\n          <select id="mm-theme-select" class="mm-field">\n            ${THEMES.map(([value, label]) => `<option value="${value}" ${value === currentTheme ? "selected" : ""}>${label}</option>`).join("")}\n          </select>\n        </div>\n\n        <div class="mm-menu-section">\n          <label class="mm-label" for="mm-gemini-input">Gemini API key</label>\n          <input id="mm-gemini-input" class="mm-field" type="password" value="${escapeHtml(ai.apiKey || "")}" autocomplete="off" placeholder="AIza..." />\n          <div class="mm-help">Stored locally in <code>MM_ai_settings</code>.</div>\n        </div>\n\n        <div class="mm-menu-actions">\n          <button type="button" class="mm-primary-button" id="mm-save-settings">Save Settings</button>\n          <button type="button" class="mm-secondary-button" id="mm-refresh-dbs">Refresh Databases</button>\n        </div>\n\n        <div class="mm-menu-status" id="mm-menu-status"></div>\n\n        <div class="mm-menu-note">\n          Add databases by placing a folder in <code>public/local-databases</code> containing a <code>.db</code>, <code>.sqlite</code>, or <code>.bin</code> file, then use Refresh Databases or reload the app.\n        </div>\n      </aside>\n    `;
        document.body.appendChild(root);
        installStyles();
        root.querySelectorAll("[data-close-menu]").forEach(el => el.addEventListener("click", closeMenu));
        root.querySelector("#mm-theme-select").addEventListener("change", event => setTheme(event.target.value));
        root.querySelector("#mm-save-settings").addEventListener("click", () => {
            setTheme(root.querySelector("#mm-theme-select").value);
            setGeminiKey(root.querySelector("#mm-gemini-input").value);
            root.querySelector("#mm-menu-status").textContent = "Saved.";
            setTimeout(closeMenu, 400);
        });
        root.querySelector("#mm-refresh-dbs").addEventListener("click", () => refreshLocalDatabases(root.querySelector("#mm-menu-status")));
    }
    function escapeHtml(value) {
        return String(value || "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
    }
    function installStyles() {
        if (document.getElementById("mingming-local-menu-styles")) return;
        const style = document.createElement("style");
        style.id = "mingming-local-menu-styles";
        style.textContent = `\n      #${MENU_ID} { position: fixed; inset: 0; z-index: 2147483647; color: var(--text-primary); font-family: 'Inter', sans-serif; }\n      #${MENU_ID} .mm-menu-backdrop { position: absolute; inset: 0; background: rgba(0,0,0,.5); backdrop-filter: blur(8px); -webkit-backdrop-filter: blur(8px); }\n      #${MENU_ID} .mm-menu-panel {\n        position: absolute; top: 0; left: 0; width: min(380px, calc(100vw - 32px)); height: 100%;\n        background: rgba(22, 27, 34, 0.75); backdrop-filter: blur(20px) saturate(180%); -webkit-backdrop-filter: blur(20px) saturate(180%);\n        border-right: 1px solid rgba(255, 255, 255, 0.1);\n        box-shadow: 0 24px 80px rgba(0,0,0,.4); padding: 24px; overflow-y: auto;\n      }\n      #${MENU_ID} .mm-menu-header { display: flex; align-items: center; justify-content: space-between; gap: 12px; margin-bottom: 24px; padding-bottom: 16px; border-bottom: 1px solid rgba(255,255,255,0.08); }\n      #${MENU_ID} .mm-menu-title { font-size: 22px; font-weight: 800; background: linear-gradient(135deg, var(--accent-primary), #FFB74D); -webkit-background-clip: text; -webkit-text-fill-color: transparent; background-clip: text; }\n      #${MENU_ID} .mm-menu-subtitle { color: var(--text-secondary); font-size: 12px; opacity: 0.7; }\n      #${MENU_ID} .mm-help, #${MENU_ID} .mm-menu-note, #${MENU_ID} .mm-menu-status { color: var(--text-secondary); font-size: 12px; }\n      #${MENU_ID} .mm-icon-button {\n        width: 36px; height: 36px; border-radius: 12px; border: 1px solid rgba(255,255,255,0.1);\n        background: rgba(255,255,255,0.05); color: var(--text-primary); cursor: pointer;\n        display: flex; align-items: center; justify-content: center; font-size: 16px;\n        transition: all 200ms ease-out;\n      }\n      #${MENU_ID} .mm-icon-button:hover { background: rgba(255,255,255,0.1); border-color: rgba(255,255,255,0.2); }\n      #${MENU_ID} .mm-menu-section { margin: 18px 0; }\n      #${MENU_ID} .mm-label { display: block; font-size: 11px; font-weight: 700; margin-bottom: 8px; color: var(--text-secondary); text-transform: uppercase; letter-spacing: 0.5px; }\n      #${MENU_ID} .mm-field {\n        width: 100%; box-sizing: border-box; border: 1px solid rgba(255,255,255,0.1);\n        border-radius: 12px; padding: 12px 14px;\n        background: rgba(255,255,255,0.05); color: var(--text-primary); font-size: 14px;\n        transition: all 200ms ease-out; outline: none;\n      }\n      #${MENU_ID} .mm-field:focus { border-color: var(--accent-primary); box-shadow: 0 0 0 3px rgba(255,154,60,0.15); }\n      #${MENU_ID} .mm-field option { background: var(--bg-secondary); color: var(--text-primary); }\n      #${MENU_ID} .mm-menu-actions { display: grid; grid-template-columns: 1fr; gap: 12px; margin-top: 24px; }\n      #${MENU_ID} .mm-primary-button, #${MENU_ID} .mm-secondary-button {\n        border: 0; border-radius: 12px; padding: 12px 16px; font-weight: 700; cursor: pointer;\n        transition: all 200ms ease-out; font-size: 14px;\n      }\n      #${MENU_ID} .mm-primary-button {\n        background: var(--accent-primary); color: white;\n        box-shadow: 0 4px 12px rgba(255,154,60,0.2);\n      }\n      #${MENU_ID} .mm-primary-button:hover { transform: translateY(-2px); box-shadow: 0 6px 20px rgba(255,154,60,0.3); }\n      #${MENU_ID} .mm-primary-button:active { transform: translateY(0); }\n      #${MENU_ID} .mm-secondary-button {\n        background: rgba(255,255,255,0.05); color: var(--text-primary);\n        border: 1px solid rgba(255,255,255,0.1);\n      }\n      #${MENU_ID} .mm-secondary-button:hover { background: rgba(255,255,255,0.1); border-color: rgba(255,255,255,0.2); }\n      #${MENU_ID} .mm-menu-status { min-height: 18px; margin-top: 14px; }\n      #${MENU_ID} .mm-menu-note {\n        margin-top: 20px; padding: 14px; border: 1px solid rgba(255,255,255,0.08);\n        border-radius: 12px; background: rgba(255,255,255,0.03); line-height: 1.5;\n      }\n      #${MENU_ID} .mm-menu-note code { background: rgba(255,255,255,0.08); padding: 2px 6px; border-radius: 4px; font-size: 11px; }\n    `;
        document.head.appendChild(style);
    }
    // Original sidebar button handler removed — app's built-in sidebar is used directly.
    // The renderMenu/closeMenu functions are kept for programmatic use if needed.
    // document.addEventListener('click', (event) => {
    //   const button = event.target.closest('button[aria-label="Open menu"], button[title="Menu"]');
    //   if (!button) return;
    //   event.preventDefault();
    //   event.stopPropagation();
    //   renderMenu();
    // }, true);
        window.MingMingLocalMenu = {
        open: renderMenu,
        close: closeMenu
    };
})();