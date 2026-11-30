// ----------------------------------------------------------------
// utils.js — Core utility functions
// ----------------------------------------------------------------
// Provides path resolution for Electron vs browser (assetUrl)
// and icon URL builders. All path helpers produce app:// prefixed
// URLs when running in Electron.
//
// Exports: assetUrl, iconUrl, iconPath
// Imports: none
// Used by: constants.js, platform.js, many UI components
// ----------------------------------------------------------------

import { isElectron, isTauri } from './platform.js';

function assetUrl(e) {
    return (isElectron() || isTauri()) && !window.location.href.includes("localhost") ? `/${e.replace(/^\.?\/+/, "")}` : e;
}

function iconUrl(e) {
    return assetUrl(e);
}

function iconPath(e) {
    return assetUrl(`icons/${e}`);
}

export { assetUrl, iconUrl, iconPath };
