import { cO as e, r as t, cP as a, C as s, b as r, X as o, cQ as n, aP as i, aQ as l, cR as c, cS as d, cT as m, bS as h, B as u, cU as p, bt as g, a9 as x, bR as MinimizeIcon, cA as UndoIcon, dK as InvertIcon, dP as ContrastIcon } from "./vendor.js";

import { logger as b, toastApi as f, Z_LAYER } from "./index.js";

import { base64ToBytes } from "./helpers.js";

const v = {
    BASIC: {
        ALLOWED_TAGS: [ "p", "br", "b", "i", "em", "strong", "u", "s", "sub", "sup", "h1", "h2", "h3", "h4", "h5", "h6", "ul", "ol", "li", "blockquote", "code", "pre", "a", "span", "div" ],
        ALLOWED_ATTR: [ "href", "target", "rel", "class", "id" ],
        ALLOWED_URI_REGEXP: /^(?:(?:(?:f|ht)tps?|mailto|tel|callto|sms|cid|xmpp):|[^a-z]|[a-z+.-]+(?:[^a-z+.-:]|$))/i
    },
    MEDICAL: {
        ALLOWED_TAGS: [ "p", "br", "b", "i", "em", "strong", "u", "s", "sub", "sup", "h1", "h2", "h3", "h4", "h5", "h6", "ul", "ol", "li", "blockquote", "code", "pre", "a", "span", "div", "section", "img", "figure", "figcaption", "table", "thead", "tbody", "tr", "th", "td", "dl", "dt", "dd", "mark", "small", "del", "ins" ],
        ALLOWED_ATTR: [ "href", "target", "rel", "class", "id", "style", "src", "alt", "title", "width", "height", "colspan", "rowspan", "data-src", "data-local-src", "data-*", "data-type", "data-learningcard-id", "data-section-id", "data-anker", "data-lxid", "data-sxid", "data-sememe-id", "data-phrasegroup-id", "data-qxids", "data-source" ],
        ALLOWED_URI_REGEXP: /^(?:(?:(?:f|ht)tps?|mailto|tel|callto|sms|cid|xmpp|data|blob|local):|#|\.|\/|[a-z0-9-_]+\/|[a-z0-9-_.]+$)/i
    },
    MEDICAL_NO_COLORS: {
        ALLOWED_TAGS: [ "p", "br", "b", "i", "em", "strong", "u", "s", "sub", "sup", "h1", "h2", "h3", "h4", "h5", "h6", "ul", "ol", "li", "blockquote", "code", "pre", "a", "span", "div", "section", "img", "figure", "figcaption", "table", "thead", "tbody", "tr", "th", "td", "dl", "dt", "dd", "mark", "small", "del", "ins" ],
        ALLOWED_ATTR: [ "href", "target", "rel", "class", "id", "style", "src", "alt", "title", "width", "height", "colspan", "rowspan", "data-*", "data-type", "data-learningcard-id", "data-section-id", "data-anker", "data-lxid", "data-sxid", "data-sememe-id", "data-phrasegroup-id", "data-qxids", "data-source" ],
        ALLOWED_URI_REGEXP: /^(?:(?:(?:f|ht)tps?|mailto|tel|callto|sms|cid|xmpp|data|blob|local):|#|\.|\/|[a-z0-9-_]+\/|[a-z0-9-_.]+$)/i,
        STRIP_COLORS: !0
    },
    MEDICAL_WITH_STYLES: {
        ALLOWED_TAGS: [ "p", "br", "b", "i", "em", "strong", "u", "s", "sub", "sup", "h1", "h2", "h3", "h4", "h5", "h6", "ul", "ol", "li", "blockquote", "code", "pre", "a", "span", "div", "img", "figure", "figcaption", "table", "thead", "tbody", "tr", "th", "td", "dl", "dt", "dd", "mark", "small", "del", "ins" ],
        ALLOWED_ATTR: [ "href", "target", "rel", "class", "id", "style", "src", "alt", "title", "width", "height", "colspan", "rowspan", "data-src", "data-local-src", "data-*", "data-type", "data-learningcard-id", "data-section-id", "data-anker" ],
        ALLOWED_URI_REGEXP: /^(?:(?:(?:f|ht)tps?|mailto|tel|callto|sms|cid|xmpp|data|blob|local):|#|\.|\/|[a-z0-9-_]+\/|[a-z0-9-_.]+$)/i
    },
    STRICT: {
        ALLOWED_TAGS: [ "p", "br", "b", "i", "em", "strong" ],
        ALLOWED_ATTR: []
    }
};
// MEDICAL without anchors. DOMPurify's FORBID_TAGS drops the <a> element but
// keeps its text (KEEP_CONTENT), which is what condition prose wants. href is
// deliberately not listed in FORBID_ATTR: sanitizeHtml's own FORBID_ATTR would
// overwrite an object-level list.
v.MEDICAL_NO_LINKS = {
    ...v.MEDICAL,
    FORBID_TAGS: [ "a" ]
};
const sanitizeHtml = (t, a = "MEDICAL") => {
    if (!t || "string" != typeof t) return "";
    const s = "string" == typeof a ? v[a] : a, r = "MEDICAL_NO_COLORS" === a || "object" == typeof a && a.STRIP_COLORS;
    r && (e.addHook("uponSanitizeAttribute", (e, t) => {
        if (e instanceof Element && "SPAN" === e.tagName) {
            const t = e.getAttribute("class") || "";
            if (e.hasAttribute("data-highlight-id") || t.includes("highlighted-text")) return;
        }
        var a;
        "src" === t.attrName && t.attrValue && t.attrValue.startsWith("local:") && t.attrValue.startsWith("local://"), 
        "style" === t.attrName && t.attrValue && (t.attrValue = (a = t.attrValue) ? a.split(";").filter(e => {
            const t = e.trim().toLowerCase();
            return !(t.startsWith("color:") || t.startsWith("background-color:") || t.startsWith("background:") && (t.includes("rgb") || t.includes("#") || t.includes("white") || t.includes("black")));
        }).join(";").trim() : "");
    }), e.addHook("afterSanitizeElements", e => {
        if (e instanceof Element && "SPAN" === e.tagName && e.classList.contains("highlighted-text") && e.hasAttribute("data-color")) {
            const t = e.getAttribute("data-color");
            if (t) {
                const a = e;
                a.style.setProperty("--highlight-bg", t), a.style.backgroundColor = t;
            }
        }
    }));
    const o = e.sanitize(t, {
        ...s,
        RETURN_DOM: !1,
        RETURN_DOM_FRAGMENT: !1,
        FORCE_BODY: !0,
        SANITIZE_DOM: !0,
        FORBID_ATTR: [ "onerror", "onload", "onclick", "onmouseover", "onmouseout", "onfocus", "onblur", "onchange", "onsubmit", "onreset", "onkeydown", "onkeyup", "onkeypress", "formaction", "xlink:href", "xmlns:xlink" ]
    });
    return r && (e.removeHook("uponSanitizeAttribute"), e.removeHook("afterSanitizeElements")), 
    o;
}, rewriteBareImgSrc = t => {
    if (!t || !t.includes("<img")) return t;
    const a = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';
    return t.replace(/<img([^>]*?)src=["']([^"']*?)["']([^>]*?)>/gi, (t, s, r, o) => {
        if (!r || r === "undefined" || r === "null" || r.startsWith("blob:") || r.startsWith("data:") || r.startsWith("http://") || r.startsWith("https://") || r.startsWith("mingming-local://") || r.startsWith("app://")) return t;
        const n = r.split("/").pop();
        if (!n || !n.includes(".")) return t;
        let i = r;
        return r.startsWith("media/") || r.startsWith("media-e/") ? i = r : r.startsWith("/") ? i = r.substring(1) : i = "media/" + n, 
        `<img${s}src="${a}" data-src="${i}"${o}>`;
    });
}, stripHtmlTags = t => t && "string" == typeof t ? e.sanitize(t, {
    ALLOWED_TAGS: [],
    ALLOWED_ATTR: []
}) : "", {useMemo: j} = a, SafeHtml = t.memo(({html: e, className: a = "", tag: s = "div", sanitizeLevel: r = "MEDICAL", onSanitized: o, style: n, id: i, ariaLabel: l}) => {
    const c = {
        className: a,
        style: n,
        id: i,
        "aria-label": l,
        dangerouslySetInnerHTML: {
            __html: j(() => {
                if (!e || "string" != typeof e) return "";
                const t = rewriteBareImgSrc(sanitizeHtml(e, r));
                return t !== e && o && (b.warn("HTML content was sanitized - potentially dangerous content removed", {
                    originalLength: e.length,
                    sanitizedLength: t.length,
                    removed: e.length - t.length
                }), o(e, t)), t;
            }, [ e, r, o ])
        }
    };
    return t.createElement(s, c);
});

function parseMediaList(e) {
    if (!e || "string" != typeof e) return {
        images: [],
        audio: [],
        video: [],
        all: []
    };
    const t = e.split(",").map(e => e.trim()).filter(e => e.length > 0), a = [], s = [], r = [];
    return t.forEach(e => {
        const t = e.toLowerCase();
        /\.(png|jpg|jpeg|gif|webp|bmp|svg)$/i.test(t) ? a.push(e) : /\.(mp4|webm|mov)$/i.test(t) ? r.push(e) : /\.(mp3|wav|ogg|m4a|aac|flac)$/i.test(t) ? s.push(e) : a.push(e);
    }), {
        images: a,
        audio: s,
        video: r,
        all: t
    };
}

function isAudioFile(e) {
    return /\.(mp3|wav|ogg|m4a|aac|flac)$/i.test(e);
}

function useDraggableWindow() {
    const nodeRef = t.useRef(null), dragStateRef = t.useRef(null);
    const dragRef = t.useCallback(node => {
        nodeRef.current = node;
    }, []);
    const lockSelect = () => {
        document.body.style.userSelect = "none";
        document.body.style.webkitUserSelect = "none";
    }, unlockSelect = () => {
        document.body.style.userSelect = "";
        document.body.style.webkitUserSelect = "";
    };
    t.useEffect(() => () => {
        // A modal can unmount mid-drag (Escape); never leave the page locked.
        unlockSelect();
        document.documentElement.classList.remove("mm-drag-active");
    }, []);
    const onPointerMove = t.useCallback(e => {
        const d = dragStateRef.current, node = nodeRef.current;
        if (!d || !node) return;
        e.preventDefault();
        const maxX = Math.max(0, window.innerWidth - d.w), maxY = Math.max(0, window.innerHeight - d.h);
        const x = Math.min(Math.max(0, e.clientX - d.offX), maxX);
        const y = Math.min(Math.max(0, e.clientY - d.offY), maxY);
        node.style.left = `${x}px`;
        node.style.top = `${y}px`;
    }, []);
    const endDrag = t.useCallback(e => {
        if (!dragStateRef.current) return;
        dragStateRef.current = null;
        unlockSelect();
        nodeRef.current && nodeRef.current.classList.remove("mm-dragging");
        document.documentElement.classList.remove("mm-drag-active");
        document.removeEventListener("pointermove", onPointerMove);
        document.removeEventListener("pointerup", endDrag);
        document.removeEventListener("pointercancel", endDrag);
    }, [ onPointerMove ]);
    const onPointerDown = t.useCallback(e => {
        const node = nodeRef.current;
        if (!node) return;
        if (e.button != null && 0 !== e.button) return;
        if (e.target.closest && e.target.closest("button, a, input, select, textarea, [data-no-drag]")) return;
        e.preventDefault();
        const r = node.getBoundingClientRect();
        // Freeze the rendered geometry and switch to explicit left/top so the
        // drag moves the box directly. `left`/`top` are not in the global `*`
        // transition list, so the window follows the cursor with no easing.
        node.style.position = "fixed";
        node.style.left = `${r.left}px`;
        node.style.top = `${r.top}px`;
        node.style.width = `${r.width}px`;
        node.style.height = `${r.height}px`;
        node.style.maxWidth = "none";
        node.style.maxHeight = "none";
        node.style.margin = "0";
        node.style.transform = "none";
        lockSelect();
        node.classList.add("mm-dragging");
        document.documentElement.classList.add("mm-drag-active");
        dragStateRef.current = {
            offX: e.clientX - r.left,
            offY: e.clientY - r.top,
            w: r.width,
            h: r.height
        };
        document.addEventListener("pointermove", onPointerMove);
        document.addEventListener("pointerup", endDrag);
        document.addEventListener("pointercancel", endDrag);
    }, [ onPointerMove, endDrag ]);
    return { dragRef, handleProps: { onPointerDown } };
}

// Fullscreen wrappers: WebKitGTK / older WebViews only expose the prefixed API,
// and document.exitFullscreen is missing entirely on some of them.
function fullscreenElement() {
    return document.fullscreenElement || document.webkitFullscreenElement || null;
}

function requestFullscreen(node) {
    const fn = node.requestFullscreen || node.webkitRequestFullscreen;
    return fn ? Promise.resolve(fn.call(node)) : Promise.reject(new Error("Fullscreen API unavailable"));
}

function exitFullscreen() {
    const fn = document.exitFullscreen || document.webkitExitFullscreen;
    return fn ? Promise.resolve(fn.call(document)) : Promise.reject(new Error("Fullscreen API unavailable"));
}

function ImageViewer({onClose: e, title: a, imageUrl: v, filename: y, showCaption: w = !1, captionContent: j, images: L, currentIndex: k = 0, onNavigate: N}) {
    const { dragRef: dragNodeRef, handleProps: dragHandle } = useDraggableWindow();
    const [E, S] = t.useState(100), [A, C] = t.useState(0), [D, R] = t.useState({
        x: 0,
        y: 0
    }), [T, _] = t.useState(!1), [O, I] = t.useState(!0), [W, z] = t.useState(!1), [M, P] = t.useState("idle"), [U, V] = t.useState(!1), $ = s.isNativePlatform() && "android" === s.getPlatform(), F = ((e, t) => !(!t || !function(e) {
        return /\.(mp4|webm|mov)$/i.test(e);
    }(t)) || /\.(mp4|webm|ogg|mov)$/i.test(e))(v, L?.[k]?.filename || y), qe = ((e, t) => !(!t || !function(e) {
        return /\.(mp3|wav|m4a|aac|flac)$/i.test(e);
    }(t)) || /\.(mp3|wav|m4a|aac|flac)$/i.test(e))(v, L?.[k]?.filename || y), G = t.useRef(null), H = t.useRef({
        zoom: 100,
        position: {
            x: 0,
            y: 0
        },
        dragStart: {
            x: 0,
            y: 0
        },
        isDragging: !1,
        lastTap: 0,
        touchStartDistance: 0,
        touchStartZoom: 100
    }), B = L && L.length > 1;
    // Zoom / reset / fullscreen float over the image, so they fade away while the
    // figure is being read and come back as soon as the pointer moves over it.
    const [controlsVisible, setControlsVisible] = t.useState(!0), [isFullscreen, setIsFullscreen] = t.useState(!1);
    // Colour treatment for specimens / radiographs. Kept apart from the view
    // transform: `filter` on the image, `transform` for zoom / rotation / pan.
    const [inverted, setInverted] = t.useState(!1), [contrast, setContrast] = t.useState(100);
    const cardRef = t.useRef(null), controlsTimerRef = t.useRef(null);
    const showControls = t.useCallback(() => {
        setControlsVisible(!0), clearTimeout(controlsTimerRef.current), controlsTimerRef.current = setTimeout(() => setControlsVisible(!1), 1000);
    }, []);
    // The drag hook owns a callback ref, so merge both onto the card node.
    const cardNodeRef = t.useCallback(node => {
        cardRef.current = node, dragNodeRef(node);
    }, [ dragNodeRef ]);
    t.useEffect(() => {
        showControls();
        return () => clearTimeout(controlsTimerRef.current);
    }, [ showControls ]);
    t.useEffect(() => {
        const onFullscreenChange = () => setIsFullscreen(fullscreenElement() === cardRef.current);
        return document.addEventListener("fullscreenchange", onFullscreenChange), document.addEventListener("webkitfullscreenchange", onFullscreenChange), () => {
            document.removeEventListener("fullscreenchange", onFullscreenChange), document.removeEventListener("webkitfullscreenchange", onFullscreenChange);
            // Never leave the app stuck in fullscreen if the viewer unmounts.
            const el = fullscreenElement();
            if (el && el.classList.contains("mm-media-viewer-card")) exitFullscreen().catch(() => {});
        };
    }, []);
    const toggleFullscreen = t.useCallback(async () => {
        const node = cardRef.current;
        if (!node) return;
        try {
            if (fullscreenElement()) await exitFullscreen(); else {
                // A drag freezes left/top/width/height inline; clear it so the card
                // can fill the screen instead of keeping its dragged box.
                node.style.position = "", node.style.left = "", node.style.top = "", node.style.width = "", node.style.height = "", node.style.maxWidth = "", node.style.maxHeight = "", node.style.margin = "", node.style.transform = "";
                await requestFullscreen(node);
            }
        } catch (err) {
            b.warn("Fullscreen unavailable", err, "ImageViewer"), fullscreenElement() || f.warning("Fullscreen is not available on this device.");
        }
        showControls();
    }, [ showControls ]);
    // Size the desktop window to the media: a fixed 90vh / max-w-5xl box left a
    // portrait image floating in an empty black stage.
    const [naturalSize, setNaturalSize] = t.useState(null), [viewport, setViewport] = t.useState({
        w: window.innerWidth,
        h: window.innerHeight
    });
    t.useEffect(() => {
        const onResize = () => setViewport({
            w: window.innerWidth,
            h: window.innerHeight
        });
        return window.addEventListener("resize", onResize), () => window.removeEventListener("resize", onResize);
    }, []);
    t.useEffect(() => {
        z(!1), V(!1);
    }, [ v ]), t.useEffect(() => {
        H.current.zoom = E, H.current.position = D, H.current.isDragging = T;
    }, [ E, D, T ]), t.useEffect(() => {
        const e = setTimeout(() => I(!1), 3e3);
        return () => clearTimeout(e);
    }, []);
    const X = () => {
        S(100), C(0), R({
            x: 0,
            y: 0
        }), setInverted(!1), setContrast(100);
    }, Y = () => {
        if (B && N && void 0 !== k) {
            const e = k > 0 ? k - 1 : L.length - 1;
            N(e), X();
        }
    }, Z = () => {
        if (B && N && void 0 !== k) {
            const e = k < L.length - 1 ? k + 1 : 0;
            N(e), X();
        }
    };
    t.useEffect(() => {
        const t = t => {
            // The contrast slider is a native range input: leave its arrow keys alone.
            if ("Escape" === t.key) return t.preventDefault(), t.stopPropagation(), void e();
            const tag = t.target && t.target.tagName;
            if ("INPUT" === tag || "TEXTAREA" === tag || "SELECT" === tag) return;
            "ArrowLeft" === t.key ? (t.preventDefault(), t.stopPropagation(), Y()) : "ArrowRight" === t.key && (t.preventDefault(), 
            t.stopPropagation(), Z());
        };
        return window.addEventListener("keydown", t, {
            capture: !0
        }), () => window.removeEventListener("keydown", t, {
            capture: !0
        });
    }, [ k, L, e ]);
    const q = () => {
        100 === H.current.zoom ? (S(200), I(!0), setTimeout(() => I(!1), 3e3)) : X();
    }, Q = e => {
        if (e.length < 2) return 0;
        const t = e[0].clientX - e[1].clientX, a = e[0].clientY - e[1].clientY;
        return Math.sqrt(t * t + a * a);
    };
    t.useEffect(() => {
        const e = G.current;
        if (!e) return;
        const t = e => {
            // Dragging the contrast thumb must not start a pinch / pan.
            if (e.target && e.target.closest && e.target.closest(".mm-media-adjust")) return;
            const {zoom: t, position: a} = H.current, s = (new Date).getTime(), r = s - H.current.lastTap;
            if (2 === e.touches.length) e.cancelable && e.preventDefault(), H.current.touchStartDistance = Q(e.touches), 
            H.current.touchStartZoom = t; else if (1 === e.touches.length) {
                if (r < 300 && r > 0) return e.cancelable && e.preventDefault(), e.stopPropagation(), 
                q(), void (H.current.lastTap = 0);
                t > 100 && (_(!0), H.current.dragStart = {
                    x: e.touches[0].clientX - a.x,
                    y: e.touches[0].clientY - a.y
                }), H.current.lastTap = s;
            }
        }, a = e => {
            if (e.target && e.target.closest && e.target.closest(".mm-media-adjust")) return;
            const {isDragging: t, zoom: a, touchStartZoom: s, touchStartDistance: r, dragStart: o} = H.current;
            if (2 === e.touches.length) {
                e.cancelable && e.preventDefault();
                const t = Q(e.touches) / r, a = Math.min(Math.max(s * t, 50), 300);
                S(a);
            } else 1 === e.touches.length && t && a > 100 && (e.cancelable && e.preventDefault(), 
            R({
                x: e.touches[0].clientX - o.x,
                y: e.touches[0].clientY - o.y
            }));
        }, s = () => {
            _(!1), H.current.touchStartDistance = 0;
        };
        return e.addEventListener("touchstart", t, {
            passive: !1
        }), e.addEventListener("touchmove", a, {
            passive: !1
        }), e.addEventListener("touchend", s), () => {
            e.removeEventListener("touchstart", t), e.removeEventListener("touchmove", a), e.removeEventListener("touchend", s);
        };
    }, []);
    // Fit the media inside the viewport minus the header/toolbar rows, then give
    // the stage the media aspect ratio so no empty band is left around it. A
    // quarter turn swaps the ratio so a rotated image still fits.
    const hasNaturalSize = naturalSize && naturalSize.w > 0 && naturalSize.h > 0, rotatedQuarterTurn = 90 === A || 270 === A;
    let mediaWidth = null, mediaHeight = null, mediaRatio = null;
    if (hasNaturalSize) {
        const stageWidth = rotatedQuarterTurn ? naturalSize.h : naturalSize.w, stageHeight = rotatedQuarterTurn ? naturalSize.w : naturalSize.h;
        // Fullscreen hides all chrome, so the media gets the whole viewport and is
        // allowed to upscale to fill it; the windowed view stops at natural size.
        const maxWidth = isFullscreen ? viewport.w : Math.max(280, viewport.w - 48), maxHeight = isFullscreen ? viewport.h : Math.max(180, 0.88 * viewport.h - (j ? 152 : 120)), fit = Math.min(maxWidth / stageWidth, maxHeight / stageHeight);
        mediaWidth = Math.round(fit >= 1 && !isFullscreen ? Math.max(260, stageWidth) : stageWidth * fit);
        mediaHeight = Math.round(mediaWidth * stageHeight / stageWidth);
        mediaRatio = `${stageWidth} / ${stageHeight}`;
    }
    // A narrow window keeps the adjust pill to the icon + slider only, and a
    // hair-thin window drops the pinch hint (it would wrap over the image).
    const compactAdjust = mediaWidth ? mediaWidth < 420 : viewport.w < 480;
    const tooNarrowForHint = mediaWidth ? mediaWidth < 300 : viewport.w < 340;
    const J = () => _(!1), ee = "var(--text-primary)", te = "#ffffff", ae = "var(--border-color)", se = r.jsx("div", {
        className: `fixed inset-0 flex items-center justify-center z-[${Z_LAYER.imageViewer}] sm:p-4 animate-in fade-in duration-200 pointer-events-none`,
        // Press on the backdrop only: a drag released outside the viewer would
        // otherwise deliver a click here and close it.
        onPointerDown: ev => ev.target === ev.currentTarget && e(),
        style: {
            pointerEvents: "none",
            paddingTop: "env(safe-area-inset-top)",
            paddingBottom: "env(safe-area-inset-bottom)",
            paddingLeft: "env(safe-area-inset-left)",
            paddingRight: "env(safe-area-inset-right)"
        },
        children: r.jsxs("div", {
            ref: cardNodeRef,
            className: "sm:rounded-lg shadow-2xl w-full h-full sm:h-[90vh] sm:max-w-5xl flex flex-col mm-media-viewer-card" + (mediaWidth ? " mm-media-viewer-card--sized" : ""),
            onClick: e => e.stopPropagation(),
            style: {
                pointerEvents: "auto",
                ...(mediaWidth ? {
                    "--mm-media-width": `${mediaWidth}px`,
                    "--mm-media-ratio": mediaRatio
                } : {})
            },
            children: [ r.jsxs("div", {
                className: "mm-media-header px-3 py-1.5 sm:px-4 sm:py-2 flex justify-between items-center sm:rounded-t-lg shadow shrink-0 gap-2",
                style: {
                    zIndex: Z_LAYER.mediaChrome,
                    backgroundColor: "var(--accent-primary)",
                    color: te,
                    cursor: isFullscreen ? "default" : "move",
                    touchAction: "none",
                    userSelect: "none"
                },
                // A fullscreen card must not be draggable, or the drag would pin a
                // fixed px box inside the screen again.
                ...(isFullscreen ? {} : dragHandle),
                children: [ r.jsxs("div", {
                    className: "flex items-center gap-2 overflow-hidden min-w-0",
                    children: [ r.jsx("span", {
                        className: "text-xs sm:text-sm font-semibold shrink-0",
                        children: qe ? "Audio" : F ? "Video" : "Image"
                    }), a && r.jsx("span", {
                        className: "text-[10px] sm:text-xs opacity-80 truncate min-w-0",
                        children: a
                    }), B && r.jsxs("span", {
                        className: "text-[10px] sm:text-xs opacity-60 shrink-0",
                        children: [ "(", (k ?? 0) + 1, "/", L?.length, ")" ]
                    }) ]
                }), r.jsx("button", {
                    onClick: e,
                    className: "rounded-full p-1 transition-colors hover:bg-white/20 active:bg-white/30 flex-shrink-0",
                    style: {
                        color: te
                    },
                    "aria-label": "Close image viewer",
                    children: r.jsx(o, {
                        className: "w-4 h-4"
                    })
                }) ]
            }), r.jsxs("div", {
                ref: G,
                className: "flex-1 overflow-hidden p-0 sm:p-4 flex items-center justify-center relative touch-none min-h-0 mm-media-stage",
                // Any pointer activity over the media brings the floating controls back.
                onPointerEnter: showControls,
                onPointerDown: showControls,
                onMouseDown: qe || F ? void 0 : e => {
                    showControls(), E > 100 && (_(!0), H.current.dragStart = {
                        x: e.clientX - D.x,
                        y: e.clientY - D.y
                    });
                },
                onMouseMove: qe || F ? void 0 : e => {
                    showControls(), T && E > 100 && R({
                        x: e.clientX - H.current.dragStart.x,
                        y: e.clientY - H.current.dragStart.y
                    });
                },
                onMouseUp: qe || F ? void 0 : J,
                onMouseLeave: qe || F ? void 0 : J,
                onDoubleClick: qe || F ? void 0 : q,
                style: {
                    cursor: qe || F ? "default" : E > 100 ? T ? "grabbing" : "grab" : "default"
                },
                children: [ qe ? r.jsx("audio", {
                    src: v,
                    controls: !0,
                    autoPlay: !1,
                    style: {
                        maxWidth: "100%",
                        maxHeight: "100%"
                    },
                    onError: () => {
                        b.error("Audio failed to load", new Error("Audio load error"), "ImageViewer"), z(!0);
                    },
                    onCanPlay: () => {
                        b.debug("Audio loaded", {
                            imageUrl: v
                        }, "ImageViewer"), z(!1);
                    }
                }, v) : F ? r.jsx("video", {
                    src: v,
                    controls: !0,
                    autoPlay: !1,
                    playsInline: !0,
                    style: {
                        maxWidth: "100%",
                        maxHeight: "100%",
                        objectFit: "contain"
                    },
                    onError: () => {
                        b.error("Video failed to load", new Error("Video load error"), "ImageViewer"), z(!0);
                    },
                    onLoadedData: () => {
                        b.debug("Video loaded", {
                            imageUrl: v
                        }, "ImageViewer"), z(!1);
                    },
                    onLoadedMetadata: e => {
                        const el = e.currentTarget;
                        el.videoWidth && el.videoHeight && setNaturalSize({
                            w: el.videoWidth,
                            h: el.videoHeight
                        });
                    }
                }, v) : W ? r.jsxs("div", {
                    className: "flex flex-col items-center justify-center text-gray-400 p-8",
                    children: [ r.jsx("svg", {
                        className: "w-16 h-16 mb-4",
                        fill: "none",
                        stroke: "currentColor",
                        viewBox: "0 0 24 24",
                        children: r.jsx("path", {
                            strokeLinecap: "round",
                            strokeLinejoin: "round",
                            strokeWidth: 1.5,
                            d: "M4 16l4.586-4.586a2 2 0 012.828 0L16 16m-2-2l1.586-1.586a2 2 0 012.828 0L20 14m-6-6h.01M6 20h12a2 2 0 002-2V6a2 2 0 00-2-2H6a2 2 0 00-2 2v12a2 2 0 002 2z"
                        })
                    }), r.jsx("p", {
                        className: "text-lg font-medium",
                        children: "Image not available"
                    }), r.jsx("p", {
                        className: "text-sm mt-1",
                        children: "The image could not be loaded"
                    }) ]
                }) : r.jsx("img", {
                    src: v,
                    alt: a,
                    draggable: !1,
                    onError: e => {
                        const t = e.target;
                        b.error("Image failed to load", new Error("Image load error"), "ImageViewer");
                        const a = t.src;
                        if (a.startsWith("blob:") || a.includes("highresdefault_") || t.dataset.fallbackAttempted) z(!0); else {
                            const e = a.split("/"), s = e[e.length - 1];
                            e[e.length - 1] = `highresdefault_${s}`;
                            const r = e.join("/");
                            t.dataset.fallbackAttempted = "true", t.src = r;
                        }
                    },
                    onLoad: e => {
                        z(!1);
                        const el = e.currentTarget;
                        el.naturalWidth && el.naturalHeight && setNaturalSize({
                            w: el.naturalWidth,
                            h: el.naturalHeight
                        });
                    },
                    style: {
                        transform: `scale(${E / 100}) rotate(${A}deg) translate(${D.x}px, ${D.y}px)`,
                        // Colour treatment is instant (a transition would lag the slider).
                        filter: `invert(${inverted ? 1 : 0}) contrast(${contrast}%)`,
                        transition: T ? "none" : "transform 0.2s ease-in-out",
                        maxWidth: rotatedQuarterTurn ? "none" : "100%",
                        maxHeight: rotatedQuarterTurn ? "none" : "100%",
                        // The fitted box keeps the stage filled edge to edge. A
                        // quarter turn swaps it, since the rotated bbox is h x w.
                        ...(mediaWidth && mediaHeight ? {
                            width: `${rotatedQuarterTurn ? mediaHeight : mediaWidth}px`,
                            height: `${rotatedQuarterTurn ? mediaWidth : mediaHeight}px`
                        } : {}),
                        objectFit: "contain",
                        userSelect: "none",
                        pointerEvents: "none"
                    }
                }), !qe && !F && E > 100 && O && r.jsxs("div", {
                    className: "absolute top-4 right-4 bg-black/60 text-white backdrop-blur-sm px-3 py-1.5 rounded-full text-xs flex items-center gap-1.5 shadow animate-fade-in pointer-events-none",
                    children: [ r.jsx(n, {
                        className: "h-3 w-3"
                    }), r.jsx("span", {
                        children: "Drag to pan"
                    }) ]
                }), !qe && !F && 100 === E && O && !tooNarrowForHint && r.jsx("div", {
                    className: "absolute top-4 left-1/2 transform -translate-x-1/2 bg-black/60 text-white backdrop-blur-sm px-4 py-2 rounded-full text-xs shadow animate-fade-in pointer-events-none",
                    style: {
                        maxWidth: "calc(100% - 1.5rem)",
                        textAlign: "center"
                    },
                    children: "Double tap or pinch to zoom"
                }), !qe && !F && r.jsxs("div", {
                    className: "mm-media-controls absolute bottom-3 right-3 flex flex-col items-center gap-1 rounded-xl border p-1 shadow-lg select-none",
                    style: {
                        zIndex: Z_LAYER.mediaControls,
                        borderColor: ae,
                        color: ee,
                        opacity: controlsVisible ? 1 : 0,
                        pointerEvents: controlsVisible ? "auto" : "none",
                        transition: "opacity 0.25s ease"
                    },
                    // Keep panning / double-tap zoom from starting under the buttons,
                    // and keep the stack awake while it is being used.
                    onPointerDown: e => {
                        e.stopPropagation(), showControls();
                    },
                    onMouseDown: e => e.stopPropagation(),
                    onDoubleClick: e => e.stopPropagation(),
                    children: [ r.jsx("button", {
                        onClick: () => S(e => Math.min(e + 25, 300)),
                        disabled: E >= 300,
                        className: "w-8 h-8 flex items-center justify-center rounded-lg bg-[var(--bg-tertiary)] border border-[var(--border-color)] disabled:opacity-40 transition-all active:scale-95",
                        "aria-label": "Zoom in",
                        title: "Zoom in",
                        children: r.jsx(c, {
                            className: "h-4 w-4"
                        })
                    }), r.jsxs("div", {
                        className: "text-[10px] font-mono tabular-nums text-center leading-none py-1 min-w-8",
                        children: [ Math.round(E), "%" ]
                    }), r.jsx("button", {
                        onClick: () => S(e => Math.max(e - 25, 50)),
                        disabled: E <= 50,
                        className: "w-8 h-8 flex items-center justify-center rounded-lg bg-[var(--bg-tertiary)] border border-[var(--border-color)] disabled:opacity-40 transition-all active:scale-95",
                        "aria-label": "Zoom out",
                        title: "Zoom out",
                        children: r.jsx(d, {
                            className: "h-4 w-4"
                        })
                    }), r.jsx("button", {
                        onClick: X,
                        className: "w-8 h-8 flex items-center justify-center rounded-lg bg-[var(--bg-tertiary)] border border-[var(--border-color)] transition-all active:scale-95",
                        "aria-label": "Reset view",
                        title: "Reset view",
                        children: r.jsx(UndoIcon, {
                            className: "h-4 w-4"
                        })
                    }), r.jsx("button", {
                        onClick: toggleFullscreen,
                        className: "w-8 h-8 flex items-center justify-center rounded-lg bg-[var(--bg-tertiary)] border border-[var(--border-color)] transition-all active:scale-95",
                        "aria-label": isFullscreen ? "Exit fullscreen" : "Fullscreen",
                        title: isFullscreen ? "Exit fullscreen" : "Fullscreen",
                        children: isFullscreen ? r.jsx(MinimizeIcon, {
                            className: "h-4 w-4"
                        }) : r.jsx(h, {
                            className: "h-4 w-4"
                        })
                    }) ]
                }), !qe && !F && r.jsxs("div", {
                    className: "mm-media-adjust absolute bottom-3 left-3 flex items-center gap-1.5 rounded-xl border px-2 py-1.5 shadow-lg select-none",
                    style: {
                        zIndex: Z_LAYER.mediaControls,
                        borderColor: ae,
                        color: ee,
                        // Leave room for the zoom stack on the right (42px + 12px
                        // inset) so the two clusters can never overlap.
                        maxWidth: "calc(100% - 5rem)",
                        opacity: controlsVisible ? 1 : 0,
                        pointerEvents: controlsVisible ? "auto" : "none",
                        transition: "opacity 0.25s ease"
                    },
                    // Same protocol as the zoom stack: no pan, no double-tap zoom,
                    // and interacting keeps the cluster awake.
                    onPointerDown: e => {
                        e.stopPropagation(), showControls();
                    },
                    onMouseDown: e => e.stopPropagation(),
                    onDoubleClick: e => e.stopPropagation(),
                    children: [ r.jsx("button", {
                        onClick: () => setInverted(e => !e),
                        className: "h-8 px-2 flex items-center justify-center rounded-lg border transition-all active:scale-95 shrink-0 " + (inverted ? "bg-[var(--accent-primary)] border-transparent" : "bg-[var(--bg-tertiary)] border-[var(--border-color)]"),
                        style: inverted ? {
                            color: "#ffffff"
                        } : void 0,
                        "aria-label": inverted ? "Disable colour inversion" : "Invert colours",
                        "aria-pressed": inverted,
                        title: inverted ? "Invert colours (on)" : "Invert colours",
                        children: r.jsx(InvertIcon, {
                            className: "h-4 w-4"
                        })
                    }), !compactAdjust && r.jsx(ContrastIcon, {
                        className: "h-4 w-4 opacity-70 shrink-0",
                        "aria-hidden": "true"
                    }), r.jsx("input", {
                        type: "range",
                        min: 50,
                        max: 200,
                        step: 5,
                        value: contrast,
                        onChange: e => setContrast(Number(e.target.value)),
                        onInput: showControls,
                        className: "mm-media-contrast-slider",
                        style: {
                            width: compactAdjust ? 64 : 110
                        },
                        "aria-label": "Contrast",
                        title: `Contrast ${contrast}%`
                    }), !compactAdjust && r.jsxs("span", {
                        className: "text-[10px] font-mono tabular-nums w-8 text-center shrink-0",
                        children: [ contrast, "%" ]
                    }) ]
                }) ]
            }), j ? r.jsx("div", {
                className: "mm-media-caption border-t bg-[var(--bg-secondary)] shrink-0 cursor-pointer select-none",
                style: {
                    borderColor: ae,
                    color: ee
                },
                onClick: () => V(e => !e),
                children: U ? r.jsxs("div", {
                    className: "relative",
                    children: [ j, r.jsx("div", {
                        className: "text-center pb-1",
                        children: r.jsx("span", {
                            className: "text-[10px] opacity-40",
                            children: "tap to collapse"
                        })
                    }) ]
                }) : r.jsxs("div", {
                    className: "px-4 py-2 flex items-center justify-center gap-1.5",
                    children: [ r.jsx("span", {
                        className: "text-xs opacity-60 font-medium",
                        children: "Show caption"
                    }), r.jsx("svg", {
                        className: "w-3 h-3 opacity-40",
                        fill: "none",
                        stroke: "currentColor",
                        viewBox: "0 0 24 24",
                        children: r.jsx("path", {
                            strokeLinecap: "round",
                            strokeLinejoin: "round",
                            strokeWidth: 2,
                            d: "M19 9l-7 7-7-7"
                        })
                    }) ]
                })
            }) : w && a ? r.jsx("div", {
                className: "mm-media-caption px-4 py-3 text-center border-t bg-[var(--bg-secondary)] shrink-0",
                style: {
                    borderColor: ae,
                    color: ee
                },
                children: r.jsx("p", {
                    className: "text-xs sm:text-sm font-medium opacity-90 line-clamp-2",
                    children: a
                })
            }) : null, r.jsxs("div", {
                className: "mm-media-toolbar flex items-center justify-evenly sm:justify-center gap-1.5 sm:gap-2 px-2 py-2 sm:py-2.5 border-t sm:rounded-b-lg safe-area-bottom pb-4 sm:pb-2.5 shrink-0 overflow-x-auto no-scrollbar",
                style: {
                    borderColor: ae,
                    color: ee
                },
                children: [ B && r.jsxs(r.Fragment, {
                    children: [ r.jsxs("button", {
                        onClick: Y,
                        className: "h-8 px-2 flex items-center justify-center gap-1.5 rounded-xl bg-[var(--bg-tertiary)] border border-[var(--border-color)] transition-all active:scale-95 flex-shrink-0",
                        "aria-label": "Previous",
                        children: [ r.jsx(i, {
                            className: "h-4 w-4"
                        }), r.jsx("span", {
                            className: "hidden sm:inline text-xs font-medium mm-media-toolbar-label",
                            children: "Prev"
                        }) ]
                    }), r.jsxs("button", {
                        onClick: Z,
                        className: "h-8 px-2 flex items-center justify-center gap-1.5 rounded-xl bg-[var(--bg-tertiary)] border border-[var(--border-color)] transition-all active:scale-95 flex-shrink-0",
                        "aria-label": "Next",
                        children: [ r.jsx("span", {
                            className: "hidden sm:inline text-xs font-medium mm-media-toolbar-label",
                            children: "Next"
                        }), r.jsx(l, {
                            className: "h-4 w-4"
                        }) ]
                    }), !qe && !F && r.jsx("div", {
                        className: "w-px h-5 mx-1 bg-[var(--border-color)] flex-shrink-0"
                    }) ]
                }), !qe && !F && r.jsxs(r.Fragment, {
                    children: [ r.jsxs("button", {
                        onClick: () => C(e => (e + 90) % 360),
                        className: "h-8 px-2 flex items-center justify-center gap-1.5 rounded-xl bg-[var(--bg-tertiary)] border border-[var(--border-color)] transition-all active:scale-95 flex-shrink-0",
                        "aria-label": "Rotate image",
                        children: [ r.jsx(m, {
                            className: "h-4 w-4"
                        }), r.jsx("span", {
                            className: "hidden sm:inline text-xs font-medium mm-media-toolbar-label",
                            children: "Rotate"
                        }) ]
                    }), r.jsx("div", {
                        className: "w-px h-5 mx-1 bg-[var(--border-color)] flex-shrink-0"
                    }), r.jsxs("button", {
                        onClick: async () => {
                            if (v && "copying" !== M) {
                                P("copying");
                                try {
                                    let e;
                                    if (v.startsWith("data:")) {
                                        const [t, a] = v.split(","), s = t.match(/:(.*?);/)?.[1] || "image/jpeg", o = base64ToBytes(a);
                                        e = new Blob([ o ], {
                                            type: s
                                        });
                                    } else {
                                        const t = await fetch(v);
                                        if (!t.ok) throw new Error(`Fetch failed: ${t.status}`);
                                        const a = await t.blob();
                                        e = a.type.startsWith("image/") ? a : new Blob([ a ], {
                                            type: "image/jpeg"
                                        });
                                    }
                                    const t = URL.createObjectURL(e), a = await new Promise((e, a) => {
                                        const s = new Image;
                                        s.onload = () => {
                                            URL.revokeObjectURL(t);
                                            const r = document.createElement("canvas");
                                            r.width = s.naturalWidth || s.width, r.height = s.naturalHeight || s.height;
                                            const o = r.getContext("2d");
                                            o ? (o.drawImage(s, 0, 0), r.toBlob(t => {
                                                t ? e(t) : a(new Error("Canvas toBlob returned null"));
                                            }, "image/png")) : a(new Error("Canvas context unavailable"));
                                        }, s.onerror = () => {
                                            URL.revokeObjectURL(t), a(new Error("Failed to load image for PNG conversion"));
                                        }, s.src = t;
                                    });
                                    await navigator.clipboard.write([ new ClipboardItem({
                                        "image/png": a
                                    }) ]), P("copied"), f.success("Image copied to clipboard!");
                                } catch (e) {
                                    b.error("Failed to copy image", e instanceof Error ? e : new Error(String(e)), "ImageViewer"), 
                                    P("error"), f.error("Failed to copy image. Please try again.");
                                }
                                setTimeout(() => P("idle"), 2500);
                            }
                        },
                        disabled: "copying" === M,
                        className: "h-8 px-2 flex items-center justify-center gap-1.5 rounded-xl bg-[var(--bg-tertiary)] border border-[var(--border-color)] disabled:opacity-50 transition-all active:scale-95 flex-shrink-0",
                        "aria-label": $ ? "Share image" : "Copy image",
                        children: [ "copied" === M ? r.jsx(u, {
                            className: "h-4 w-4 text-green-500"
                        }) : $ ? r.jsx(p, {
                            className: "h-4 w-4"
                        }) : r.jsx(g, {
                            className: "h-4 w-4"
                        }), r.jsx("span", {
                            className: "hidden sm:inline text-xs font-medium mm-media-toolbar-label",
                            children: "copied" === M ? $ ? "Shared!" : "Copied!" : "error" === M ? "Failed" : "copying" === M ? "..." : $ ? "Share" : "Copy"
                        }) ]
                    }) ]
                }) ]
            }) ]
        })
    });
    return "undefined" == typeof document ? null : x.createPortal(se, document.body);
}

SafeHtml.displayName = "SafeHtml";

export { ImageViewer, SafeHtml, stripHtmlTags, isAudioFile, parseMediaList, sanitizeHtml, rewriteBareImgSrc };