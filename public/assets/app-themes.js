// ----------------------------------------------------------------
// app-themes.js — the single registry of app-wide colour themes
// ----------------------------------------------------------------
// Every place that lists themes (Settings picker, local menu, boot script
// default, useTheme's isDark) reads this registry instead of keeping its
// own copy. The palettes themselves live in mm-ui-legacy.css under
// :root[data-theme='<id>'].
//
// Adding a theme:
//   1. add an entry here,
//   2. add its :root[data-theme='<id>'] block (full token contract,
//      see docs/THEMES.md) to mm-ui-legacy.css,
//   3. run npm run gate (tests/electron/app-themes.test.cjs checks both).
//
// Exports: APP_THEMES, APP_THEME_FAMILIES, DEFAULT_APP_THEME, getAppTheme,
//          normalizeAppTheme, isDarkTheme, applyAppTheme
// Imports: none (leaf module)
// Used by: ui-components.js, UserSettings.js, local-menu.js, index.js
// ----------------------------------------------------------------

const DEFAULT_APP_THEME = "light";

// `isDark` is metadata, never inferred from the id: a theme can be light or
// dark regardless of what it is named, and the native chrome (status bar,
// toaster, color-scheme) must follow the palette, not the name.
const APP_THEMES = [
    {
        id: "light",
        label: "Light",
        isDark: !1,
        family: "Classic",
        description: "The original bright look.",
        swatch: [ "#f6f8fa", "#ffffff", "#E67E22", "#000000" ]
    },
    {
        id: "dark",
        label: "Dark",
        isDark: !0,
        family: "Classic",
        description: "The original dark look.",
        swatch: [ "#0d1117", "#161b22", "#FF9A3C", "#ffffff" ]
    },
    {
        id: "surgical-scrub",
        label: "Surgical Scrub",
        isDark: !0,
        family: "Classic",
        description: "Sterile theatre greens on a deep surgical suite.",
        swatch: [ "#0F1419", "#101C20", "#26A69A", "#E8F5E8" ]
    },
    {
        id: "champion-gold",
        label: "Champion Gold",
        isDark: !0,
        family: "Classic",
        description: "Rich gold on a dark brown base.",
        swatch: [ "#171208", "#241B0B", "#FFD700", "#FFF8E1" ]
    },
    {
        id: "modern",
        label: "Modern",
        isDark: !1,
        family: "Modern",
        description: "Flat, cool neutrals with an indigo accent.",
        swatch: [ "#F2F1EE", "#FBFAF7", "#1C1C1A", "#141413" ]
    },
    {
        id: "modern-dark",
        label: "Modern Dark",
        isDark: !0,
        family: "Modern",
        description: "Deep graphite with a soft indigo accent.",
        swatch: [ "#0B0B0C", "#141415", "#F4F3EF", "#F4F3EF" ]
    },
    {
        id: "khyber-light",
        label: "Khyber Light",
        isDark: !1,
        family: "Khyber",
        description: "Warm porcelain with maroon ink and accents.",
        swatch: [ "#FAF4F2", "#FFFFFF", "#7D1F2E", "#2B0F13" ]
    },
    {
        id: "khyber",
        label: "Khyber",
        isDark: !0,
        family: "Khyber",
        description: "Oxblood maroon with parchment text and a rose accent.",
        swatch: [ "#171012", "#201418", "#C96674", "#F6EDEB" ]
    }
];

// Display order for grouped pickers (first appearance wins).
const APP_THEME_FAMILIES = [ ...new Set(APP_THEMES.map(theme => theme.family)) ];

function getAppTheme(id) {
    return APP_THEMES.find(theme => theme.id === id) || APP_THEMES.find(theme => theme.id === DEFAULT_APP_THEME);
}

function normalizeAppTheme(id) {
    return getAppTheme(id).id;
}

function isDarkTheme(id) {
    return !!getAppTheme(id).isDark;
}

// The one place the active theme reaches the DOM: attribute + native chrome.
// Deliberately does not toggle a `dark` class — the app is driven by
// data-theme and index.css keeps its `.dark` rules as redundant leftovers.
function applyAppTheme(id) {
    const theme = getAppTheme(id);
    if ("undefined" != typeof document) {
        document.documentElement.setAttribute("data-theme", theme.id);
        const meta = document.querySelector('meta[name="theme-color"]');
        meta && meta.setAttribute("content", theme.swatch[0]);
    }
    return theme.id;
}

export {
    APP_THEMES,
    APP_THEME_FAMILIES,
    DEFAULT_APP_THEME,
    getAppTheme,
    normalizeAppTheme,
    isDarkTheme,
    applyAppTheme
};
