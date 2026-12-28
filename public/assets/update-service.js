// ----------------------------------------------------------------
// update-service.js — one GitHub release lookup
// ----------------------------------------------------------------
// Used by update-checker.js (startup modal) and the About modal so the
// endpoint, the 8 s abort and the asset choice exist once.
//
// Exports: fetchLatestRelease, pickAsset
// Imports: none (leaf module)
// ----------------------------------------------------------------

// Primary first (code repo releases); MingMing-releases mirror as fallback.
const RELEASE_API = [
    "https://api.github.com/repos/Grung-khan/MingMing/releases/latest",
    "https://api.github.com/repos/Grung-khan/MingMing-releases/releases/latest",
];

async function fetchLatestRelease() {
    for (const url of RELEASE_API) {
        const release = await fetchFrom(url);
        if (release) return release;
    }
    return null;
}

async function fetchFrom(apiUrl) {
    const controller = typeof AbortController !== "undefined" ? new AbortController() : null;
    const timer = controller ? setTimeout(function () { controller.abort(); }, 8000) : null;
    try {
        const res = await fetch(apiUrl, {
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

function pickAsset(assets) {
    if (!Array.isArray(assets) || !assets.length) return null;
    const ua = (navigator.userAgent || "").toLowerCase();
    let m = null;
    if (ua.includes("android")) m = assets.find(function (a) { return /\.apk$/i.test(a.name); });
    else if (ua.includes("windows")) m = assets.find(function (a) { return /setup\.exe$/i.test(a.name); }) || assets.find(function (a) { return /\.exe$/i.test(a.name); });
    else if (ua.includes("linux")) m = assets.find(function (a) { return /\.deb$/i.test(a.name); }) || assets.find(function (a) { return /\.rpm$/i.test(a.name); });
    return m ? m.browser_download_url : null;
}

export { fetchLatestRelease, pickAsset };
