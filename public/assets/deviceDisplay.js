// ----------------------------------------------------------------
// deviceDisplay.js — Device icon/name display utilities
// ----------------------------------------------------------------
// Provides getDeviceDisplayName (human-readable device name from
// user agent), getPlatformName (platform label), and getPlatformIcon
// (platform icon identifier). Handles Electron, Android, iOS, and
// browser detection with model extraction.
//
// Exports: getDeviceDisplayName, getPlatformName,
//          getPlatformIcon
// Imports: none
// Used by: AdminPage, UserSettings, device management UI
// ----------------------------------------------------------------

function cleanSpaces(str) {
    return str.replace(/\s+/g, " ").trim();
}

function isBrowserUserAgent(ua) {
    return /mozilla\/5\.0|applewebkit|chrome\/|safari\//i.test(ua);
}

function isElectronDevice(device) {
    const deviceId = function(dev) {
        return (dev.device_id || "").trim();
    }(device), infoString = getDeviceInfoString(device);
    return deviceId.startsWith("ELC_") || infoString.includes("electron") || infoString.includes("mingming desktop");
}

function extractAndroidModel(ua) {
    let cleaned = cleanSpaces(ua);
    return cleaned = cleaned.replace(/^.*?android [^;]+;\s*/i, ""), cleaned = cleaned.replace(/\)\s*.*$/, ""), 
    cleaned = cleaned.replace(/\s+build\/.*$/i, ""), cleaned = cleaned.replace(/;\s*wv\b.*$/i, ""), cleaned = cleaned.replace(/;\s*(?:miuibrowser|chrome|version|mobile|safari).*$/i, ""), 
    cleaned = cleaned.replace(/;.*$/, ""), cleanSpaces(cleaned.replace(/[();]/g, ""));
}

function getDeviceInfoString(device) {
    return [ device.device_id || "", device.device_platform || "", device.device_name || "", device.browser_info || "" ].join(" ").toLowerCase();
}

function getPlatformName(device) {
    const infoString = getDeviceInfoString(device);
    if (isElectronDevice(device)) {
        const osName = function(dev) {
            const info = getDeviceInfoString(dev);
            return info.includes("windows") ? "Windows" : info.includes("macintosh") || info.includes("mac os") || info.includes("macos") ? "macOS" : info.includes("linux") ? "Linux" : info.includes("android") ? "Android" : info.includes("iphone") || info.includes("ipad") || info.includes("ios") ? "iOS" : "";
        }(device);
        return osName ? `Electron App • ${osName}` : "Electron App";
    }
    return infoString.includes("android") ? "Android App" : infoString.includes("iphone") || infoString.includes("ipad") || infoString.includes("ios") ? "iOS App" : infoString.includes("windows") ? "Windows" : infoString.includes("macintosh") || infoString.includes("mac os") || infoString.includes("macos") ? "macOS" : infoString.includes("linux") ? "Linux" : infoString.includes("chrome") || infoString.includes("firefox") || infoString.includes("safari") || infoString.includes("edge") || infoString.includes("mozilla") ? "Web" : "Unknown platform";
}

function getPlatformIcon(device) {
    const platform = getPlatformName(device).toLowerCase();
    return platform.includes("android") || platform.includes("ios") ? "📱" : platform.includes("electron") || "windows" === platform || "macos" === platform || "linux" === platform ? "💻" : "web" === platform ? "🌐" : "💻";
}

function getDeviceDisplayName(device) {
    const platform = getPlatformName(device).toLowerCase(), friendlyName = function(dev) {
        const name = cleanSpaces(dev.device_name || "");
        return !name || isBrowserUserAgent(name) ? "" : /build\//i.test(name) || /;\s*wv\b/i.test(name) ? extractAndroidModel(name) : name;
    }(device);
    if (isElectronDevice(device)) return !friendlyName || /^(chrome|edge|firefox|safari) on /i.test(friendlyName) || /mingming desktop/i.test(friendlyName) ? "MingMing Desktop" : `${friendlyName} (Electron)`;
    if (friendlyName) return function(dev) {
        return !isElectronDevice(dev) && getDeviceInfoString(dev).includes("android");
    }(device) ? `${friendlyName} (Android)` : friendlyName;
    if (platform.includes("android")) return "Android Device";
    if (platform.includes("ios")) return "iOS Device";
    const browserInfo = function(dev) {
        const browserStr = (dev.browser_info || "").trim();
        if (isBrowserUserAgent(browserStr)) return browserStr;
        const nameStr = (dev.device_name || "").trim();
        return isBrowserUserAgent(nameStr) ? nameStr : "";
    }(device);
    return browserInfo ? function(ua) {
        let browserName = "Browser", osName = "";
        return ua.includes("Edg/") || ua.includes("Edge/") ? browserName = "Edge" : ua.includes("Chrome") ? browserName = "Chrome" : ua.includes("Firefox") ? browserName = "Firefox" : ua.includes("Safari") && !ua.includes("Chrome") && (browserName = "Safari"), 
        ua.includes("Android") ? `${extractAndroidModel(ua) || "Android Device"} (${browserName})` : (ua.includes("Windows") ? osName = "Windows" : ua.includes("Mac OS") || ua.includes("Macintosh") ? osName = "macOS" : ua.includes("iPad") ? osName = "iPad" : ua.includes("iPhone") || ua.includes("iPod") ? osName = "iPhone" : ua.includes("Linux") && (osName = "Linux"), 
        ua.includes("MingMing") ? "MingMing Desktop" + (osName ? ` (${osName})` : "") : osName ? `${browserName} on ${osName}` : browserName);
    }(browserInfo) : "windows" === platform || "macos" === platform || "linux" === platform ? "Desktop Device" : "web" === platform ? "Web Browser" : "Unknown Device";
}

export { getDeviceDisplayName, getPlatformName, getPlatformIcon };
