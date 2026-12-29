// ----------------------------------------------------------------
// article-format-support.js — capability-driven article format support
// ----------------------------------------------------------------
// Some library formats describe their assets out of band:
//
//   * figures/tables live in a separate `Graphics` table, referenced from the
//     article HTML through `javascript:appAction(...)` links;
//   * heading text carries an end marker and list items are glyph spans;
//   * external links are wrapped in a redirector carrying a `target_url`.
//
// This module implements those format mechanics behind capability flags
// (`reader-capabilities.js`). It never asks which publisher supplied the
// library — a format either declares the capability or it does not.
//
// Exports:
//   prepareArticleHtml        — normalize article HTML for declared capabilities
//   rewriteLegacyContentClasses — map legacy content class prefixes to canonical
//   collectExternalGraphics   — extract Graphics refs into gallery buckets
//   isExternalGraphicMediaIdx — test a media idx for an external graphic
//   scrollToGraphicReference  — jump to and flash the in-article reference
//   externalRedirectTarget    — unwrap a redirector URL (`target_url`)
//   isTableReferenceLink      — is this anchor the format's "table N" link?
//   resolveTableReference     — strict, article-scoped table target lookup
//   GraphicThumb              — async thumbnail/card for a Graphics row
//
// The table-reference helpers live in `article-table-links.js` (pure, no DOM
// construction) and are re-exported here so the reader keeps one import.
// ----------------------------------------------------------------

import { r, b as n, cF as X, cG as J } from "./vendor.js";
import { cn as $e } from "./index.js";
import { READER_CAPABILITY } from "./reader-capabilities.js";
import { isTableReferenceLink, isTableTargetElement, resolveTableReference } from "./article-table-links.js";

export { isTableReferenceLink, isTableTargetElement, resolveTableReference };

const GRAPHIC_MEDIA_PREFIX = "graphic-ref-";
const flashTimers = new WeakMap();

function decodeAttr(raw) {
    return String(raw || "")
        .replace(/&quot;/g, '"')
        .replace(/&amp;/g, "&")
        .replace(/&lt;/g, "<")
        .replace(/&gt;/g, ">");
}

/** Parse an `appAction(...)` payload into its asset descriptor, or null. */
function parseAppAction(raw) {
    try {
        const obj = JSON.parse(decodeAttr(raw));
        const meta = obj.meta || {};
        const data = obj.data?.[0] || {};
        return { obj, meta, data, type: meta.assetType || data.type };
    } catch (_) {
        return null;
    }
}

/**
 * Rewrite legacy content-class prefixes in article HTML to the canonical
 * class names, in place at ingest: `amboss-*` -> `study-*`,
 * `nbme-*` -> `exam-*`, `uworld-*-content` -> `exam-*-content`, and
 * `lexi-*` -> `drug-*` (with `lexi-drug-*` collapsing to `drug-*`, matching
 * the canonical drug-content class). Only `class` attribute values are
 * rewritten, so text and other attributes carrying those words are untouched.
 * This is a legacy-ingest shim: older databases ship the old class names in
 * their article HTML, and the stylesheet only defines the canonical ones.
 */
export function rewriteLegacyContentClasses(html) {
    if (!html || "string" != typeof html) return html;
    return html.replace(/(\bclass\s*=\s*)(["'])(.*?)\2/gi, (_m, prefix, quote, value) => {
        const rewritten = value
            .replace(/\blexi-drug-/g, "drug-")
            .replace(/\blexi-/g, "drug-")
            .replace(/\bamboss-/g, "study-")
            .replace(/\bnbme-/g, "exam-")
            .replace(/\buworld-([a-z0-9_-]*?-content)\b/g, "exam-$1");
        return `${prefix}${quote}${rewritten}${quote}`;
    });
}

/**
 * Normalize article HTML according to the config's declared capabilities.
 * `caps` comes from resolveReaderCapabilities(config).
 * Legacy content classes are always rewritten first (see above), even when
 * the resource declares no format capabilities.
 */
export function prepareArticleHtml(html, caps) {
    if (!html) return html;
    let t = rewriteLegacyContentClasses(html);
    if (!caps) return t;
    if (caps.has(READER_CAPABILITY.APP_ACTION_LINKS)) {
        t = t.replace(/<a\s([^>]*)>([^<]*)<\/span>/g, "<a $1>$2</a>");
        // Rewrite appAction links; tag graphic references so the media gallery
        // and scroll-to-media can target them (the asset lives in a table).
        t = t.replace(/href\s*=\s*"javascript:appAction\(([^"]*)\);?"/gi, (m, raw) => {
            let extra = "";
            const parsed = parseAppAction(raw);
            if (parsed && "graphic" === parsed.type && parsed.data.id != null) {
                const gid = String(parsed.data.id).replace(/[^0-9A-Za-z_-]/g, "");
                const subtype = String(parsed.data.subtype || parsed.meta.subtype || "").replace(/"/g, "");
                const label = String(parsed.data.label || "").replace(/"/g, "&quot;");
                extra = ` data-graphic-ref-id="${gid}" data-graphic-ref-subtype="${subtype}" data-graphic-ref-label="${label}" data-media-idx="${GRAPHIC_MEDIA_PREFIX}${gid}"`;
            }
            return `href="#" data-app-action="${raw}"${extra}`;
        });
    }
    if (caps.has(READER_CAPABILITY.HTML_NORMALIZATION)) {
        // Heading end marker (" — ") — drop only when it terminates the heading.
        t = t.replace(/<span[^>]*class="[^"]*\bheadingEndMark\b[^"]*"[^>]*>[\s\S]*?<\/span>/gi, "");
        t = t.replace(/(&#160;|\s|&nbsp;)*(&#8212;|&mdash;|—)(&#160;|\s|&nbsp;)*/gi, (m, _a, _b, _c, offset, str) => {
            const after = str.slice(offset + m.length, offset + m.length + 80);
            return /^(<\/span>|<\/p>|<\/h[1-6]>|<\/div>)/i.test(after.replace(/^\s*/, "")) ? "" : m;
        });
        // Bullet glyphs rendered as paragraph markers -> semantic marker.
        t = t.replace(/<span[^>]*class="[^"]*\bglyph\b[^"]*"[^>]*>\s*(?:&#9679;|&#x25CF;|●|&#9675;|&#x25CB;|○|&#8226;|&#x2022;|•|&#9632;|&#x25A0;|■|&#8211;|&#x2013;|–|-)\s*<\/span>/gi, '<span class="mm-list-bullet" aria-hidden="true"></span>');
    }
    return t;
}

/** True when a media idx names an external Graphics-table asset. */
export function isExternalGraphicMediaIdx(mediaIdx) {
    return "string" == typeof mediaIdx && mediaIdx.startsWith(GRAPHIC_MEDIA_PREFIX);
}

/**
 * Extract external graphic refs from a parsed document into gallery buckets.
 * Detects prepared `data-graphic-ref-id` elements and raw appAction links
 * (the gallery may receive unprepared content).
 */
export function collectExternalGraphics(doc, seen, tables, figures) {
    if (!doc) return;
    const addGraphic = (gid, subtype, label) => {
        if (!gid) return;
        const mediaIdx = `${GRAPHIC_MEDIA_PREFIX}${gid}`;
        if (seen.has(mediaIdx)) return;
        seen.add(mediaIdx);
        const st = String(subtype || "");
        const item = {
            type: "external-graphic",
            mediaIdx,
            graphicId: String(gid),
            subtype: st,
            label: label || "",
            caption: label || "",
        };
        if (/table/i.test(st) || /table/i.test(label || "")) tables.push(item);
        else figures.push(item);
    };
    doc.querySelectorAll("[data-graphic-ref-id]").forEach(e => {
        addGraphic(
            e.getAttribute("data-graphic-ref-id"),
            e.getAttribute("data-graphic-ref-subtype"),
            e.getAttribute("data-graphic-ref-label") || e.textContent?.trim()
        );
    });
    doc.querySelectorAll('a[href*="javascript:appAction"]').forEach(e => {
        const href = e.getAttribute("href") || "";
        const m = href.match(/appAction\(([\s\S]*?)\);?\s*"?\s*$/);
        if (!m) return;
        const parsed = parseAppAction(m[1]);
        if (parsed && "graphic" === parsed.type && parsed.data.id != null) {
            addGraphic(String(parsed.data.id), parsed.data.subtype || parsed.meta.subtype, parsed.data.label || e.textContent?.trim());
        }
    });
}

/**
 * Scroll to the in-article reference for an external graphic and flash it, so
 * the reader sees where it lives instead of the asset opening immediately.
 */
export function scrollToGraphicReference(el) {
    if (!el) return false;
    const target = el.closest("[data-app-action]") || el;
    const container = target.closest(".overflow-y-auto");
    if (container) {
        const cr = container.getBoundingClientRect(), tr = target.getBoundingClientRect();
        container.scrollTo({ top: Math.max(0, container.scrollTop + (tr.top - cr.top) - Math.max(80, cr.height * 0.3)), behavior: "smooth" });
    } else {
        target.scrollIntoView({ behavior: "smooth", block: "center" });
    }
    target.classList.remove("mm-graphic-target-flash");
    void target.offsetWidth; // reflow to restart animation
    target.classList.add("mm-graphic-target-flash");
    const previous = flashTimers.get(target);
    previous && clearTimeout(previous);
    flashTimers.set(target, setTimeout(() => {
        target.classList.remove("mm-graphic-target-flash");
        flashTimers.delete(target);
    }, 3200));
    return true;
}

/**
 * Unwrap a redirector URL: when the link carries the target in its documented
 * query param, navigate to the target instead of the redirector. Format-agnostic:
 * the wrapper is recognized by its parameter, never by its hostname. Generic
 * `url` / `u` params are deliberately not followed - ordinary links carry them.
 */
export function externalRedirectTarget(url) {
    if (!url) return url;
    try {
        const u = new URL(url, window.location.href);
        if (u.protocol !== "http:" && u.protocol !== "https:") return url;
        const raw = u.searchParams.get("target_url");
        if (!raw) return url;
        let candidate = raw;
        try { candidate = decodeURIComponent(candidate); } catch (_) {}
        if (/^https?:\/\//i.test(candidate)) return candidate;
    } catch (_) {}
    return url;
}

/**
 * Keyboard activation for a clickable non-button element: role, focusability
 * and Enter/Space handling in one place. Returns no props when there is no
 * click handler, so a non-interactive card stays non-interactive.
 */
export function activationProps(onClick, label) {
    if (!onClick) return {};
    return {
        role: "button",
        tabIndex: 0,
        "aria-label": label || void 0,
        onKeyDown: e => {
            if (e.key !== "Enter" && e.key !== " ") return;
            e.preventDefault();
            onClick(e);
        },
    };
}

/**
 * Async thumbnail/card for a Graphics-table row (figure/table/algorithm).
 * `loadGraphic(config, id)` must resolve to { base64Image?, imageHtml?, title? }.
 */
export function GraphicThumb({ graphicId, databaseConfig, label, subtype, className, onClick, compact = false, tableMode = false, loadGraphic }) {
    const [data, setData] = r.useState(null), [loading, setLoading] = r.useState(true);
    // Latest-ref: the loader is often an inline arrow, and a new identity must
    // not refetch the graphic. The effect only depends on the request inputs.
    const loadGraphicRef = r.useRef(loadGraphic);
    loadGraphicRef.current = loadGraphic;
    r.useEffect(() => {
        let alive = true;
        const load = loadGraphicRef.current;
        if (!databaseConfig || !graphicId || !load) { setLoading(false); return () => { alive = false; }; }
        setLoading(true);
        Promise.resolve(load(databaseConfig, graphicId)).then(res => {
            if (alive) setData(res || null);
        }).catch(() => { if (alive) setData(null); }).finally(() => { if (alive) setLoading(false); });
        return () => { alive = false; };
    }, [ databaseConfig, graphicId ]);
    const hasImage = !!(data && data.base64Image);
    const title = (data && data.title) || label || (subtype || "Graphic");
    if (compact) {
        return n.jsx("div", {
            className: $e("rounded overflow-hidden cursor-pointer flex-shrink-0 flex items-center justify-center", className || "w-16 h-12"),
            style: { backgroundColor: "var(--reader-bg-primary)", border: "1px solid var(--reader-border-color)" },
            ...activationProps(onClick, title),
            onClick: onClick,
            title: title,
            children: hasImage ? n.jsx("img", { src: `data:image/jpeg;base64,${data.base64Image}`, alt: title, className: "w-full h-full object-cover", loading: "lazy" }) : n.jsx(X, { className: "w-4 h-4", style: { color: "var(--reader-text-secondary)", opacity: loading ? 0.5 : 0.8 } })
        });
    }
    if (tableMode || (!hasImage && /table/i.test(subtype || ""))) {
        return n.jsxs("div", {
            className: $e("cursor-pointer rounded p-2 hover:opacity-80 transition-opacity border", className),
            style: { backgroundColor: "var(--reader-bg-primary)", borderColor: "var(--reader-border-color)" },
            ...activationProps(onClick, title),
            onClick: onClick,
            title: title,
            children: [ n.jsxs("div", { className: "flex items-center gap-1.5", children: [ n.jsx(J, { className: "w-3.5 h-3.5 flex-shrink-0", style: { color: "var(--reader-link-color)" } }), n.jsx("span", { className: "text-xs font-medium line-clamp-2", style: { color: "var(--reader-text-primary)" }, children: loading ? "Loading…" : (label || data?.title || "Table") }) ] }), !loading && (data?.title && data.title !== label) && n.jsx("p", { className: "text-[10px] mt-1 line-clamp-2", style: { color: "var(--reader-text-secondary)" }, children: data.title }) ]
        });
    }
    if (hasImage) {
        return n.jsx("div", {
            className: $e("rounded overflow-hidden cursor-pointer hover:ring-2 transition-all", className || "aspect-[4/3]"),
            style: { backgroundColor: "var(--reader-bg-primary)", "--tw-ring-color": "var(--reader-link-color)" },
            ...activationProps(onClick, title),
            onClick: onClick,
            title: title,
            children: n.jsx("img", { src: `data:image/jpeg;base64,${data.base64Image}`, alt: title, className: "w-full h-full object-cover", loading: "lazy" })
        });
    }
    return n.jsxs("div", {
        className: $e("cursor-pointer rounded p-2 hover:opacity-80 transition-opacity border flex flex-col gap-1", className),
        style: { backgroundColor: "var(--reader-bg-primary)", borderColor: "var(--reader-border-color)", minHeight: "56px" },
        ...activationProps(onClick, title),
        onClick: onClick,
        title: title,
        children: [ n.jsxs("div", { className: "flex items-center gap-1.5", children: [ n.jsx(J, { className: "w-3.5 h-3.5 flex-shrink-0", style: { color: "var(--reader-link-color)" } }), n.jsx("span", { className: "text-xs font-medium line-clamp-2", style: { color: "var(--reader-text-primary)" }, children: loading ? "Loading…" : (label || data?.title || "Graphic") }) ] }) ]
    });
}
