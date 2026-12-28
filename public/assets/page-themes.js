// ----------------------------------------------------------------
// page-themes.js — shared MingMing page colour themes
// ----------------------------------------------------------------
// Single source of truth for page-colour palettes used by qbank
// session skins (NBME, Mingming) and the article reader.
//
// Storage: canonical LS_KEYS.PAGE_THEME ("MM_page_theme"). For
// read-compat we also read legacy mingmingPageTheme from
// MM_qbank_quiz_settings and pageTheme from MM_reader_settings.
// Writes go to canonical + both legacy blobs (non-destructive).
//
// App-theme categories: page colours are offered according to the CURRENT
// app theme — light page colours under light app themes, dark page colours
// under dark app themes, plus the category-neutral follow-app entry
// ("theme") always. Categorisation keys off each palette's own `isDark`
// metadata (never the id), matched against the app theme's `isDark` from
// app-themes.js. A stored colour from the wrong category clamps to
// follow-app-theme at resolution time only (resolveEffectivePageTheme);
// the stored preference is never overwritten by clamping.

import { LS_KEYS } from "./constants.js";
import { logger } from "./logger.js";
import { isDarkTheme } from "./app-themes.js";

const DEFAULT_PAGE_THEME = "theme";

const MINGMING_PAGE_THEMES = {
    theme: null,
    paper: {
        isDark: !1,
        colors: {
            bg: "#f6f1e7",
            text: "#1f1a12",
            contentBg: "#f6f1e7",
            contentText: "#2a241b",
            border: "#ddd3c2",
            hoverBg: "#efe8da",
            correctAnswerBg: "#dcfce7",
            wrongAnswerBg: "#fee2e2",
            selectedAnswerBg: "#e8f0fe",
            hintBg: "#f3ead8",
            hintBorder: "#dccfae"
        },
        link: "#1a56db",
        linkHover: "#1e40af"
    },
    "soft-gray": {
        isDark: !1,
        colors: {
            bg: "#eef0f3",
            text: "#1c2027",
            contentBg: "#eef0f3",
            contentText: "#262b33",
            border: "#d5dae1",
            hoverBg: "#e5e8ed",
            correctAnswerBg: "#dcfce7",
            wrongAnswerBg: "#fee2e2",
            selectedAnswerBg: "#e8f0fe",
            hintBg: "#eef2f7",
            hintBorder: "#ccd6e2"
        },
        link: "#1a56db",
        linkHover: "#1e40af"
    },
    dark: {
        isDark: !0,
        colors: {
            bg: "#17191d",
            text: "#e7e9ec",
            contentBg: "#17191d",
            contentText: "#d3d7dd",
            border: "#343841",
            hoverBg: "#262a31",
            correctAnswerBg: "#23442c",
            wrongAnswerBg: "#4a2424",
            selectedAnswerBg: "#2a3038",
            hintBg: "#1d2a38",
            hintBorder: "#2c3b4c"
        },
        link: "#79b8ff",
        linkHover: "#a8cfff"
    },
    sepia: {
        isDark: !1,
        colors: {
            bg: "#f4ecd8",
            text: "#3a2e1f",
            contentBg: "#f4ecd8",
            contentText: "#433522",
            border: "#d9ccb0",
            hoverBg: "#eadfc4",
            correctAnswerBg: "#dcfce7",
            wrongAnswerBg: "#fee2e2",
            selectedAnswerBg: "#e8f0fe",
            hintBg: "#efe4c8",
            hintBorder: "#d4c49d"
        },
        link: "#1a56db",
        linkHover: "#1e40af"
    },
    sage: {
        isDark: !1,
        colors: {
            bg: "#e7ede4",
            text: "#1d2420",
            contentBg: "#e7ede4",
            contentText: "#263029",
            border: "#c7d1c2",
            hoverBg: "#dde5d8",
            correctAnswerBg: "#dcfce7",
            wrongAnswerBg: "#fee2e2",
            selectedAnswerBg: "#e8f0fe",
            hintBg: "#e1eadb",
            hintBorder: "#bfd0b8"
        },
        link: "#1a56db",
        linkHover: "#1e40af"
    },
    "warm-cream": {
        isDark: !1,
        colors: {
            bg: "#faf7f0",
            text: "#1f1b14",
            contentBg: "#faf7f0",
            contentText: "#2b2620",
            border: "#e6dfd0",
            hoverBg: "#f2ede2",
            correctAnswerBg: "#dcfce7",
            wrongAnswerBg: "#fee2e2",
            selectedAnswerBg: "#e8f0fe",
            hintBg: "#f5efe3",
            hintBorder: "#ddd2be"
        },
        link: "#1a56db",
        linkHover: "#1e40af"
    },
    solarized: {
        isDark: !1,
        colors: {
            bg: "#fdf6e3",
            text: "#073642",
            contentBg: "#fdf6e3",
            contentText: "#073642",
            border: "#eee8d5",
            hoverBg: "#f5eed6",
            correctAnswerBg: "#dcfce7",
            wrongAnswerBg: "#fee2e2",
            selectedAnswerBg: "#e8f0fe",
            hintBg: "#f7f0da",
            hintBorder: "#e6ddc4"
        },
        link: "#1a56db",
        linkHover: "#1e40af"
    },
    "oled-black": {
        isDark: !0,
        colors: {
            bg: "#000000",
            text: "#e6e6e6",
            contentBg: "#000000",
            contentText: "#d4d4d4",
            border: "#2a2a2a",
            hoverBg: "#141414",
            correctAnswerBg: "#23442c",
            wrongAnswerBg: "#4a2424",
            selectedAnswerBg: "#1a1a1a",
            hintBg: "#111827",
            hintBorder: "#1f2937"
        },
        link: "#79b8ff",
        linkHover: "#a8cfff"
    },
    "dark-sepia": {
        isDark: !0,
        colors: {
            bg: "#241e17",
            text: "#e6d8c3",
            contentBg: "#241e17",
            contentText: "#d9c9b0",
            border: "#3d3428",
            hoverBg: "#30281f",
            correctAnswerBg: "#23442c",
            wrongAnswerBg: "#4a2424",
            selectedAnswerBg: "#332b22",
            hintBg: "#2b241a",
            hintBorder: "#463a2a"
        },
        link: "#79b8ff",
        linkHover: "#a8cfff"
    },
    "dark-sage": {
        isDark: !0,
        colors: {
            bg: "#1a211c",
            text: "#dbe5dc",
            contentBg: "#1a211c",
            contentText: "#c9d6ca",
            border: "#2f3a31",
            hoverBg: "#242d26",
            correctAnswerBg: "#23442c",
            wrongAnswerBg: "#4a2424",
            selectedAnswerBg: "#263028",
            hintBg: "#1f2a22",
            hintBorder: "#344338"
        },
        link: "#79b8ff",
        linkHover: "#a8cfff"
    }
};

const MINGMING_PAGE_THEME_LABELS = {
    theme: "App theme",
    paper: "Paper",
    "soft-gray": "Soft gray",
    dark: "Dark",
    sepia: "Sepia",
    sage: "Sage",
    "warm-cream": "Warm cream",
    solarized: "Solarized light",
    "oled-black": "OLED black",
    "dark-sepia": "Dark sepia",
    "dark-sage": "Dark sage"
};

const MINGMING_PAGE_THEME_SWATCHES = Object.fromEntries(Object.entries(MINGMING_PAGE_THEMES).map(([id, palette]) => [
    id,
    palette ? [ palette.colors.bg, palette.colors.border ] : [ "var(--bg-primary)", "var(--accent-primary)" ]
]));

function normalizePageTheme(id) {
    return id && Object.prototype.hasOwnProperty.call(MINGMING_PAGE_THEMES, id) ? id : DEFAULT_PAGE_THEME;
}

// Category of a page colour, from its palette metadata: "light"
// (isDark:false), "dark" (isDark:true), or "neutral" for the follow-app
// entry (null palette) — unknown ids normalize there too.
function getPageThemeCategory(id) {
    const palette = MINGMING_PAGE_THEMES[normalizePageTheme(id)];
    return !palette ? "neutral" : palette.isDark ? "dark" : "light";
}

// The app-theme argument accepted by the helpers below: an app theme id
// (resolved through app-themes.js `isDarkTheme`), a useTheme()-shaped
// `{ isDark }` / `{ theme }` object, or a bare boolean. With no argument
// the live app theme is read from <html data-theme> the same way
// useTheme's getCurrentThemeName does, defaulting to the default (light)
// app theme when there is no document.
function appThemeIsDark(appTheme) {
    if ("boolean" === typeof appTheme) return appTheme;
    if (appTheme && "object" === typeof appTheme) return "isDark" in appTheme ? !!appTheme.isDark : isDarkTheme(appTheme.theme);
    if ("string" === typeof appTheme && appTheme) return isDarkTheme(appTheme);
    return isDarkTheme("undefined" === typeof document ? null : document.documentElement.getAttribute("data-theme"));
}

// Effective page theme for the current app theme: a stored colour from the
// other category clamps to follow-app-theme ("theme") HERE, at resolution
// time only. This never writes storage — the stored preference is left
// untouched, so switching the app theme back restores the user's page
// choice. Only an explicit picker pick (writePageTheme) writes.
function resolveEffectivePageTheme(id, appTheme) {
    const normalized = normalizePageTheme(id);
    const category = getPageThemeCategory(normalized);
    if ("neutral" === category) return normalized;
    return (appThemeIsDark(appTheme) ? "dark" : "light") === category ? normalized : DEFAULT_PAGE_THEME;
}

function getPageThemeColors(id) {
    const key = normalizePageTheme(id);
    return MINGMING_PAGE_THEMES[key] || null;
}

function getPageThemeCssVars(pageThemeColors) {
    if (!pageThemeColors) return {};
    const c = pageThemeColors.colors, dark = !!pageThemeColors.isDark;
    const link = pageThemeColors.link || (dark ? "#58a6ff" : "#1a56db");
    const linkHover = pageThemeColors.linkHover || link;
    return {
        "--bg-primary": c.bg,
        "--bg-secondary": c.contentBg,
        "--bg-tertiary": c.hoverBg,
        "--nav-bg": c.bg,
        "--text-primary": c.text,
        "--text-secondary": c.contentText,
        "--border-color": c.border,
        // Article reader tokens (DatabaseReaderAdapter.css maps --reader-* from --bg-*;
        // set explicitly so sidebar/media panel/theme surfaces update even if cascade differs).
        "--reader-bg-primary": c.bg,
        "--reader-bg-secondary": c.contentBg,
        "--reader-bg-tertiary": c.hoverBg,
        "--reader-text-primary": c.text,
        "--reader-text-secondary": c.contentText,
        "--reader-border-color": c.border,
        "--reader-accent-primary": pageThemeColors.link || (dark ? "#58a6ff" : "var(--accent-primary)"),
        "--reader-link-color": pageThemeColors.link || (dark ? "#58a6ff" : "var(--accent-primary)"),
        "--reader-heading-color": pageThemeColors.link || (dark ? "#58a6ff" : "var(--accent-primary)"),
        "--reader-table-border": c.border,
        "--reader-table-header-bg": c.hoverBg,
        "--reader-tag-bg": c.hoverBg,
        "--reader-code-bg": c.hoverBg,
        "--reader-quote-bg": c.contentBg,
        "--nbme-bg": c.bg,
        "--nbme-fg": c.text,
        "--nbme-content-bg": c.contentBg,
        "--nbme-content-text": c.contentText,
        "--nbme-border": c.border,
        "--nbme-question-border": c.border,
        "--nbme-hover-bg": c.hoverBg,
        "--nbme-muted": c.hoverBg,
        "--nbme-muted-fg": c.contentText,
        "--nbme-sidebar-bg": c.bg,
        "--nbme-sidebar-fg": c.contentText,
        "--nbme-sidebar-active": dark ? "#58a6ff" : "hsl(205, 79%, 36%)",
        "--nbme-sidebar-active-fg": "#ffffff",
        "--nbme-selected-bg": c.selectedAnswerBg,
        "--nbme-correct-bg": c.correctAnswerBg,
        "--nbme-incorrect-bg": c.wrongAnswerBg,
        "--nbme-correct": dark ? "#3fb950" : "#16a34a",
        "--nbme-incorrect": dark ? "#f85149" : "hsl(0, 100%, 42%)",
        "--content-link": pageThemeColors.link,
        "--content-link-hover": pageThemeColors.linkHover,
        // The shadcn-style token set. Settings menus and modals that live inside
        // the session subtree use these, so a page colour must re-point BOTH the
        // surface and its foreground together or text/background drift apart.
        "--background": c.bg,
        "--foreground": c.text,
        "--card": c.contentBg,
        "--card-foreground": c.contentText,
        "--popover": c.contentBg,
        "--popover-foreground": c.contentText,
        "--secondary": c.hoverBg,
        "--secondary-foreground": c.text,
        "--muted": c.hoverBg,
        "--muted-foreground": c.contentText,
        "--accent": c.hoverBg,
        "--accent-foreground": c.text,
        "--primary": c.text,
        "--primary-foreground": c.bg,
        "--border": c.border,
        "--input": c.border,
        "--ring": link,
        "--modal-bg": c.contentBg,
        "--dropdown-bg": c.contentBg,
        "--notebook-sidebar": c.bg,
        "--notebook-border": c.border,
        "--notebook-hover": c.hoverBg,
        "--notebook-selected": c.selectedAnswerBg,
        "--tree-item-hover": c.hoverBg,
        "--tree-item-selected": c.selectedAnswerBg,
        "--tree-item-selected-text": c.text,
        "--tag-bg": c.hoverBg,
        "--tag-foreground": c.text,
        "--text-tertiary": c.contentText,
        "--sidebar": c.bg,
        "--sidebar-border": c.border,
        "--editor-content": c.contentBg,
        "--editor-toolbar": c.hoverBg,
        "--editor-toolbar-bg": c.hoverBg,
        "--flashcard-bg": c.contentBg,
        "--hint-bg": c.hintBg,
        "--hint-border": c.hintBorder,
        "--selected-answer-bg": c.selectedAnswerBg,
        "--correct-answer-bg": c.correctAnswerBg,
        "--quiz-correct-bg": c.correctAnswerBg,
        "--quiz-incorrect-bg": c.wrongAnswerBg,
        "--glass-bg": c.contentBg,
        "--glass-border": c.border,
        "--modal-backdrop": dark ? "rgba(0,0,0,0.65)" : "rgba(0,0,0,0.35)"
    };
}

// Picker options for the CURRENT app theme: the follow-app entry plus
// only the page colours in the app theme's category (see header). Callers
// pass their live useTheme value (id, isDark, or the whole hook result) so
// options re-derive on app-theme change; with no argument the live
// <html data-theme> is read (see appThemeIsDark).
function buildPageThemeOptions(appTheme) {
    const dark = appThemeIsDark(appTheme);
    return Object.keys(MINGMING_PAGE_THEME_LABELS).filter(id => {
        const category = getPageThemeCategory(id);
        return "neutral" === category || (dark ? "dark" === category : "light" === category);
    }).map(id => ({
        id,
        label: MINGMING_PAGE_THEME_LABELS[id],
        swatch: MINGMING_PAGE_THEME_SWATCHES[id]
    }));
}

function readPageTheme() {
    try {
        const canonical = localStorage.getItem(LS_KEYS.PAGE_THEME);
        if (canonical) return normalizePageTheme(canonical);
    } catch {}
    try {
        const q = localStorage.getItem(LS_KEYS.QBANK_QUIZ_SETTINGS);
        if (q) {
            const parsed = JSON.parse(q);
            if (parsed && parsed.mingmingPageTheme) return normalizePageTheme(parsed.mingmingPageTheme);
        }
    } catch {}
    try {
        const r = localStorage.getItem(LS_KEYS.READER_SETTINGS);
        if (r) {
            const parsed = JSON.parse(r);
            if (parsed && parsed.pageTheme) return normalizePageTheme(parsed.pageTheme);
        }
    } catch {}
    return DEFAULT_PAGE_THEME;
}

function writePageTheme(id) {
    const normalized = normalizePageTheme(id);
    try { localStorage.setItem(LS_KEYS.PAGE_THEME, normalized); } catch (e) { // failure is logged in the catch
        logger.error("Failed to save the page theme", e, "PageThemes");
    }
    // Compat: keep legacy blobs in sync while older readers exist.
    try {
        const key = LS_KEYS.QBANK_QUIZ_SETTINGS;
        const raw = localStorage.getItem(key);
        const obj = raw ? JSON.parse(raw) : {};
        if (obj && typeof obj === "object") {
            obj.mingmingPageTheme = normalized;
            localStorage.setItem(key, JSON.stringify(obj)); // failure is logged in the catch
        }
    } catch (e) {
        logger.warn("Failed to sync the page theme into quiz settings", e, "PageThemes");
    }
    try {
        const key = LS_KEYS.READER_SETTINGS;
        const raw = localStorage.getItem(key);
        const obj = raw ? JSON.parse(raw) : {};
        if (obj && typeof obj === "object") {
            obj.pageTheme = normalized;
            localStorage.setItem(key, JSON.stringify(obj)); // failure is logged in the catch
        }
    } catch (e) {
        logger.warn("Failed to sync the page theme into reader settings", e, "PageThemes");
    }
    return normalized;
}

export {
    DEFAULT_PAGE_THEME,
    MINGMING_PAGE_THEMES,
    MINGMING_PAGE_THEME_LABELS,
    MINGMING_PAGE_THEME_SWATCHES,
    normalizePageTheme,
    getPageThemeColors,
    getPageThemeCssVars,
    buildPageThemeOptions,
    readPageTheme,
    writePageTheme,
    getPageThemeCategory,
    resolveEffectivePageTheme
};
