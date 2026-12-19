// ----------------------------------------------------------------
// shared-components.js — Shared shadcn/ui component wrappers
// ----------------------------------------------------------------
// Provides Card (with Header, Title, Description, Content), Badge
// (with variant styles), Input, TabPageHeader (shared band for the
// Libraries / Qbanks / Flashcards landing pages), and
// time-formatting helpers. All built on cva and Radix primitives
// from vendor.js.
//
// Exports (public aliases): B (Badge), C (Card), I (Input),
//   a (CardHeader), b (CardTitle), c (CardContent), d (CardDescription),
//   TabPageHeader, BackButton, TabSearchBar, TabCountLine, TabEmptyState,
//   e (formatTimeMMSS), f (formatTimeHuman), g (formatTimeHoursMinutes),
//   h (formatTimeHMS), i (formatTimeShort)
// Imports: vendor.js (React, cva, lucide icons), index.js (cn utility)
// Used by: qbank.js, DatabaseReaderAdapter.js, ArticleMode.js,
//   FlashcardModeWrapper.js
// ----------------------------------------------------------------

import { b as jsxRuntime, cJ as cva, r as React, aX as ArrowLeft, b2 as SearchIcon, aK as BrainIcon } from "./vendor.js";

import { cn } from "./index.js";

const x = cva("inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-semibold transition-colors focus:outline-none focus:ring-2 focus:ring-ring focus:ring-offset-2", {
    variants: {
        variant: {
            default: "border-transparent bg-primary text-primary-foreground shadow hover:bg-primary/80",
            secondary: "border-transparent bg-secondary text-secondary-foreground hover:bg-secondary/80",
            destructive: "border-transparent bg-destructive text-destructive-foreground shadow hover:bg-destructive/80",
            outline: "text-foreground"
        }
    },
    defaultVariants: {
        variant: "default"
    }
});

function Badge({className: t, variant: r, ...s}) {
    return jsxRuntime.jsx("div", {
        className: cn(x({
            variant: r
        }), t),
        ...s
    });
}

const Card = React.forwardRef(({className: t, bare: r = false, ...s}, a) => jsxRuntime.jsx("div", {
    ref: a,
    className: cn(r ? "" : "rounded-2xl border bg-card text-card-foreground shadow-soft transition-shadow duration-200 hover:shadow-soft-lg", t),
    ...s
}));

Card.displayName = "Card";

const CardHeader = React.forwardRef(({className: t, ...r}, s) => jsxRuntime.jsx("div", {
    ref: s,
    className: cn("flex flex-col space-y-1.5 p-6", t),
    ...r
}));

CardHeader.displayName = "CardHeader";

const CardTitle = React.forwardRef(({className: t, ...r}, s) => jsxRuntime.jsx("div", {
    ref: s,
    className: cn("font-semibold leading-none tracking-tight", t),
    ...r
}));

CardTitle.displayName = "CardTitle";

const CardDescription = React.forwardRef(({className: t, ...r}, s) => jsxRuntime.jsx("div", {
    ref: s,
    className: cn("text-sm text-muted-foreground", t),
    ...r
}));

CardDescription.displayName = "CardDescription";

const CardContent = React.forwardRef(({className: t, ...r}, s) => jsxRuntime.jsx("div", {
    ref: s,
    className: cn("p-6 pt-0", t),
    ...r
}));

CardContent.displayName = "CardContent";

const Input = React.forwardRef(({className: t, type: r, ...s}, a) => jsxRuntime.jsx("input", {
    type: r,
    className: cn("flex h-10 w-full rounded-lg border border-input bg-transparent px-3.5 py-2 text-base shadow-sm transition-all duration-200 file:border-0 file:bg-transparent file:text-sm file:font-medium file:text-foreground placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/30 focus-visible:border-ring disabled:cursor-not-allowed disabled:opacity-50 md:text-sm", t),
    ref: a,
    ...s
}));

function formatTimeHMS(e) {
    const t = Math.floor(e / 3600), r = Math.floor(e % 3600 / 60), s = e % 60;
    return `${String(t).padStart(2, "0")}:${String(r).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

function formatTimeMMSS(e) {
    const t = Math.floor(e / 60), r = e % 60;
    return `${String(t).padStart(2, "0")}:${String(r).padStart(2, "0")}`;
}

function formatTimeShort(e) {
    const t = Math.floor(e / 60), r = e % 60;
    return t > 0 ? `${t}m ${r}s` : `${r}s`;
}

function formatTimeHuman(e) {
    const t = Math.floor(e / 3600), r = Math.floor(e % 3600 / 60), s = e % 60;
    return t > 0 ? `${t}h ${r}m` : r > 0 ? `${r}m ${s}s` : `${s}s`;
}

function formatTimeHoursMinutes(e) {
    return `${Math.floor(e / 3600)}h ${Math.floor(e % 3600 / 60).toString().padStart(2, "0")}m`;
}

Input.displayName = "Input";

// Shared header band for the three resource landing pages
// (Libraries / Qbanks / Flashcards). Owns all visual styling via the
// `mm-tab-header` CSS block in mm-ui-legacy.css — the feature pages
// pass data (icon, title, subtitle, optional right-hand actions) and
// keep only their own logic, never page-chrome styling.
//
// Props:
//   onBack   — click handler (haptics/navigation stays page-owned)
//   icon     — React node rendered inside the 44px accent chip
//   title    — h1 text
//   subtitle — optional description under the title (hidden < 480px)
//   actions  — optional node pinned to the right edge of the row
function BackButton({onClick: onBack, label: backLabel = "Back", iconOnly: backIconOnly = false}) {
    if (typeof onBack !== "function") return null;
    return jsxRuntime.jsxs("button", {
        type: "button",
        onClick: onBack,
        className: "mm-back-btn" + (backIconOnly ? " mm-back-btn--icon" : ""),
        "aria-label": backLabel,
        children: [ jsxRuntime.jsx(ArrowLeft, {
            className: "mm-back-btn-icon"
        }), backIconOnly ? null : jsxRuntime.jsx("span", {
            className: "mm-back-btn-label",
            children: backLabel
        }) ]
    });
}

function TabPageHeader({onBack: pageBack, icon: pageIcon, title: headerTitle, subtitle: headerSubtitle, actions: headerActions}) {
    return jsxRuntime.jsxs("div", {
        className: "mm-tab-header",
        children: [ jsxRuntime.jsx("div", {
            className: "mm-tab-header-inner",
            children: jsxRuntime.jsxs("div", {
                className: "mm-tab-header-row",
                children: [ jsxRuntime.jsx(BackButton, {
                    onClick: pageBack
                }), jsxRuntime.jsx("div", {
                    className: "mm-tab-header-chip",
                    children: pageIcon
                }), jsxRuntime.jsxs("div", {
                    className: "mm-tab-header-heading",
                    children: [ jsxRuntime.jsx("h1", {
                        className: "mm-tab-header-title",
                        children: headerTitle
                    }), headerSubtitle && jsxRuntime.jsx("p", {
                        className: "mm-tab-header-subtitle",
                        children: headerSubtitle
                    }) ]
                }), headerActions && jsxRuntime.jsx("div", {
                    className: "mm-tab-header-actions",
                    children: headerActions
                }) ]
            })
        }) ]
    });
}

// The library mark used everywhere a library is shown: the Home card, the
// Libraries page header, the reader top bar, and the fallback for a library
// that ships no manifest icon (or whose icon path 404s). One definition so
// the four surfaces can never drift apart again.
function LibraryBookIcon({ className: iconClass, size: iconSize = 20, ...iconProps }) {
    return jsxRuntime.jsxs("svg", {
        width: iconSize,
        height: iconSize,
        viewBox: "0 0 24 24",
        fill: "none",
        className: iconClass,
        ...iconProps,
        children: [ jsxRuntime.jsx("path", {
            d: "M2 4C2 4 5 3 12 3C19 3 22 4 22 4V20C22 20 19 19 12 19C5 19 2 20 2 20V4Z",
            stroke: "currentColor",
            strokeWidth: "2",
            strokeLinejoin: "round",
            fill: "none"
        }), jsxRuntime.jsx("line", {
            x1: "12",
            y1: "3",
            x2: "12",
            y2: "19",
            stroke: "currentColor",
            strokeWidth: "1.5"
        }), jsxRuntime.jsx("line", {
            x1: "7",
            y1: "9",
            x2: "7",
            y2: "14",
            stroke: "currentColor",
            strokeWidth: "2",
            strokeLinecap: "round"
        }), jsxRuntime.jsx("line", {
            x1: "4.5",
            y1: "11.5",
            x2: "9.5",
            y2: "11.5",
            stroke: "currentColor",
            strokeWidth: "2",
            strokeLinecap: "round"
        }), jsxRuntime.jsx("line", {
            x1: "14.5",
            y1: "9",
            x2: "19",
            y2: "9",
            stroke: "currentColor",
            strokeWidth: "1.2",
            strokeLinecap: "round"
        }), jsxRuntime.jsx("line", {
            x1: "14.5",
            y1: "11.5",
            x2: "19",
            y2: "11.5",
            stroke: "currentColor",
            strokeWidth: "1.2",
            strokeLinecap: "round"
        }), jsxRuntime.jsx("line", {
            x1: "14.5",
            y1: "14",
            x2: "17",
            y2: "14",
            stroke: "currentColor",
            strokeWidth: "1.2",
            strokeLinecap: "round"
        }) ]
    });
}

// Shared "Showing N ..." count line under the landing-page search box.
//   count    — number shown bold
//   singular — unit at count 1, e.g. "library" / "question bank"
//   plural   — unit otherwise, e.g. "libraries" / "question banks"
function TabCountLine({count: shownCount, singular: unitSingular, plural: unitPlural}) {
    return jsxRuntime.jsxs("p", {
        className: "mm-tab-count",
        "aria-live": "polite",
        children: [ "Showing", " ", jsxRuntime.jsx("span", {
            className: "mm-tab-count-number",
            children: shownCount
        }), " ", 1 === shownCount ? unitSingular : unitPlural ]
    });
}

// Shared search input for the resource landing pages. Pure markup +
// styling (mm-tab-search CSS block in mm-ui-legacy.css); filtering
// logic stays in the calling page.
function TabSearchBar({placeholder: searchPlaceholder, value: searchValue, onChange: onSearchChange}) {
    const inputRef = React.useRef(null);
    React.useEffect(() => {
        // "/" or Ctrl/Cmd+K focuses the visible search field, the usual
        // command-palette muscle memory. Ignored while typing somewhere else.
        const onKey = event => {
            const target = event.target;
            const typing = target && ("INPUT" === target.tagName || "TEXTAREA" === target.tagName || target.isContentEditable);
            const slash = "/" === event.key && !event.ctrlKey && !event.metaKey && !event.altKey;
            const palette = "k" === String(event.key).toLowerCase() && (event.ctrlKey || event.metaKey);
            if (typing || (!slash && !palette)) return;
            const el = inputRef.current;
            if (!el || null === el.offsetParent) return;
            event.preventDefault();
            el.focus();
        };
        window.addEventListener("keydown", onKey);
        return () => window.removeEventListener("keydown", onKey);
    }, []);
    const setInputValue = value => {
        const el = inputRef.current;
        if (el) {
            // Drive the real input so React's onChange runs from a native
            // event instead of a hand-made {target:{value}} object.
            const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value").set;
            setter.call(el, value);
            el.dispatchEvent(new Event("input", { bubbles: true }));
            return;
        }
        onSearchChange({ target: { value } });
    };
    const clear = () => {
        setInputValue("");
        inputRef.current && inputRef.current.focus();
    };
    return jsxRuntime.jsxs("div", {
        className: "mm-tab-search",
        children: [ jsxRuntime.jsx(SearchIcon, {
            className: "mm-tab-search-icon"
        }), jsxRuntime.jsx("input", {
            ref: inputRef,
            type: "text",
            placeholder: searchPlaceholder,
            "aria-label": searchPlaceholder || "Search",
            value: searchValue,
            onChange: onSearchChange,
            onKeyDown: event => {
                if ("Escape" === event.key && searchValue) {
                    event.preventDefault();
                    setInputValue("");
                }
            },
            className: "mm-tab-search-input"
        }), searchValue ? jsxRuntime.jsx("button", {
            type: "button",
            className: "mm-tab-search-clear",
            "aria-label": "Clear search",
            onClick: clear,
            children: jsxRuntime.jsx("svg", {
                viewBox: "0 0 24 24",
                fill: "none",
                stroke: "currentColor",
                strokeWidth: 2,
                strokeLinecap: "round",
                strokeLinejoin: "round",
                "aria-hidden": "true",
                children: jsxRuntime.jsxs(jsxRuntime.Fragment, {
                    children: [ jsxRuntime.jsx("path", { d: "M18 6 6 18" }), jsxRuntime.jsx("path", { d: "m6 6 12 12" }) ]
                })
            })
        }) : null ]
    });
}

// Shared empty-state block for the resource landing pages. All pages
// had a near-duplicated text-center block; the CTA (Download link to
// the Telegram channel) lives here too. `action` is an optional node
// (the CTA), omitted while a search filter is active.
function TabEmptyState({icon: emptyIcon, title: emptyTitle, message: emptyMessage, action: emptyAction}) {
    return jsxRuntime.jsxs("div", {
        className: "mm-tab-empty",
        children: [ jsxRuntime.jsx("div", {
            className: "mm-tab-empty-icon",
            children: emptyIcon
        }), jsxRuntime.jsx("h3", {
            className: "mm-tab-empty-title",
            children: emptyTitle
        }), jsxRuntime.jsx("p", {
            className: "mm-tab-empty-message",
            children: emptyMessage
        }), emptyAction ]
    });
}

export { Badge as B, Card as C, Input as I, CardHeader as a, CardTitle as b, CardContent as c, CardDescription as d, TabPageHeader, BackButton, TabCountLine, TabSearchBar, TabEmptyState, LibraryBookIcon, BrainIcon as QbankBrainIcon, formatTimeMMSS as e, formatTimeHuman as f, formatTimeHoursMinutes as g, formatTimeHMS as h, formatTimeShort as i };