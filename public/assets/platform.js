// ----------------------------------------------------------------
// platform.js — Platform detection and runtime bridge
// ----------------------------------------------------------------
// Detects runtime environment (Electron, Tauri, Capacitor/Android,
// iOS, browser) and provides getUserId, getProgressScopeId,
// getAllUserIds, isElectron, isTauri, isNativeRuntime, getElectronAPI,
// and getPlatformInfo. Validates user IDs from localStorage and JSON
// payloads.
//
// Exports: isValidUserId, parseUserIdFromJson, getUserId,
//          getProgressScopeId, getAllUserIds, isElectron, isTauri,
//          isNativeRuntime, getElectronAPI, getPlatformInfo
// Imports: helpers.js (safeLocalStorage), constants.js (LS_KEYS),
//          runtime-bridge.js (isTauri, isElectron, isNativeRuntime)
// Used by: unified-resource-manager.js, many services, UI components
// ----------------------------------------------------------------

import { safeLocalStorage as at } from "./helpers.js";
import { LS_KEYS as He } from "./constants.js";
import { isTauri, isElectron, isNativeRuntime } from "./runtime-bridge.js";

function isValidUserId(e) {
    if (!e) return !1;
    const t = e.trim();
    return !!t && "anonymous" !== t.toLowerCase();
}

function parseUserIdFromJson(e) {
    if (!e) return null;
    try {
        const t = JSON.parse(e);
        return isValidUserId(t?.id) ? t.id : null;
    } catch {
        return null;
    }
}

function getUserId() {
    const e = [ at.getItem(He.USER_ID), at.getItem("MM_user_id"), at.getItem("mm_user_id") ];
    for (const r of e) if (isValidUserId(r)) return r;
    const t = parseUserIdFromJson(at.getItem(He.USER_DATA)) || parseUserIdFromJson(at.getItem("MM_user_data"));
    return isValidUserId(t) ? t : null;
}

// The one progress scope: every progress store (qbank, flashcards, backup)
// keys its rows with this value. `anonymous` is the fallback because no
// build writes a user id - reading the same fallback everywhere is what
// keeps a backup from skipping rows scoped to a user nobody wrote.
function getProgressScopeId() {
    return getUserId() || "anonymous";
}

function getAllUserIds(e) {
    const t = [ e, at.getItem("mm_encryption_user_id"), at.getItem(He.USER_ID), at.getItem("MM_user_id"), at.getItem("mm_user_id"), at.getItem("mm_anon_id") ], r = [];
    for (const s of t) isValidUserId(s) && (r.includes(s) || r.push(s));
    return r;
}

function getElectronAPI() {
    if (isElectron()) return window.electronAPI ?? null;
    if (isTauri()) return window.__TAURI_BRIDGE__ ?? null;
    return null;
}

function getPlatformInfo() {
    const e = getElectronAPI();
    if (e) return {
        isElectron: isElectron(),
        isTauri: isTauri(),
        isBrowser: !1,
        isAndroid: !1,
        isIOS: !1,
        platform: e.platform || (isTauri() ? 'tauri' : 'electron')
    };
    const t = navigator.userAgent.toLowerCase(), r = /android/.test(t), s = /iphone|ipad|ipod/.test(t);
    return {
        isElectron: !1,
        isTauri: !1,
        isBrowser: !r && !s,
        isAndroid: r,
        isIOS: s,
        platform: r ? "android" : s ? "ios" : "browser"
    };
}

export { isValidUserId, parseUserIdFromJson, getUserId, getProgressScopeId, getAllUserIds, isElectron, isTauri, isNativeRuntime, getElectronAPI, getPlatformInfo };
