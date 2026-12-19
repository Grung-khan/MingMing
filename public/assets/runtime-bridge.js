// ----------------------------------------------------------------
// runtime-bridge.js — Abstract runtime interface
// ----------------------------------------------------------------
// Provides a unified API for Electron, Tauri, and browser runtimes.
// The renderer calls these methods; the active runtime implements them.
//
// Exports: initRuntime, getRuntime, isNativeRuntime, isTauri, isElectron
// ----------------------------------------------------------------

import { logger } from './logger.js';

let _runtime = null;

function isTauri() {
    return typeof window !== 'undefined' && !!window.__TAURI__;
}

function isElectron() {
    return typeof window !== 'undefined' && !!window.electronAPI?.isElectron;
}

function isNativeRuntime() {
    return isTauri() || isElectron();
}

async function initRuntime() {
    if (isTauri()) {
        try {
            const mod = await import('./runtime-tauri.js');
            _runtime = mod.createTauriRuntime();
        } catch (e) {
            logger.warn('[runtime-bridge] Tauri init failed', e, 'RuntimeBridge');
        }
    }
    return _runtime;
}

function getRuntime() {
    return _runtime;
}

export { initRuntime, getRuntime, isNativeRuntime, isTauri, isElectron };
