// ----------------------------------------------------------------
// dropdown-menu.js — DropdownMenu component with sub-components
// ----------------------------------------------------------------
// Provides a DropdownMenu built on Radix primitives with trigger,
// content, item, separator, checkbox-item, radio-group, label, and
// shortcut sub-components. All styled with Tailwind classes.
//
// Exports: DropdownMenu, DropdownMenuTrigger,
//          DropdownMenuContent, DropdownMenuItem
// Imports: vendor.js (Radix primitives, React),
//          index.js (cn utility)
// Used by: AdminPage, UserSettings, toolbar menus
// ----------------------------------------------------------------

import { d1 as e, d2 as s, r as a, b as r, d3 as t, d4 as o, d5 as l, d6 as d, aQ as n, d7 as c, d8 as i, d9 as m, B as f, da as p, bx as y, db as x, dc as u } from "./vendor.js";

import { cn as N } from "./index.js";

const DropdownMenu = e, DropdownMenuTrigger = s;

a.forwardRef(({className: e, inset: s, children: a, ...t}, o) => r.jsxs(d, {
    ref: o,
    className: N("flex cursor-default select-none items-center rounded-sm px-2 py-1.5 text-sm outline-none data-[state=open]:bg-accent focus:bg-accent", s && "pl-8", e),
    ...t,
    children: [ a, r.jsx(n, {
        className: "ml-auto h-4 w-4"
    }) ]
})).displayName = d.displayName, a.forwardRef(({className: e, style: s, ...a}, t) => r.jsx(c, {
    ref: t,
    className: N("z-50 min-w-[8rem] overflow-hidden rounded-md p-1 shadow-lg", e),
    style: {
        backgroundColor: "var(--bg-secondary)",
        border: "1px solid var(--border-color)",
        color: "var(--text-primary)",
        ...s
    },
    ...a
})).displayName = c.displayName;

const DropdownMenuContent = a.forwardRef(({className: e, sideOffset: s = 4, style: a, ...l}, d) => r.jsx(t, {
    children: r.jsx(o, {
        ref: d,
        sideOffset: s,
        className: N("z-50 min-w-[8rem] overflow-hidden rounded-md p-1 shadow-md", e),
        style: {
            backgroundColor: "var(--bg-secondary)",
            border: "1px solid var(--border-color)",
            color: "var(--text-primary)",
            ...a
        },
        ...l
    })
}));

DropdownMenuContent.displayName = o.displayName;

const DropdownMenuItem = a.forwardRef(({className: e, inset: s, style: a, ...t}, o) => r.jsx(l, {
    ref: o,
    className: N("relative flex cursor-default select-none items-center rounded-sm px-2 py-1.5 text-sm outline-none transition-colors data-[disabled]:pointer-events-none data-[disabled]:opacity-50", s && "pl-8", e),
    style: {
        color: "var(--text-primary)",
        ...a
    },
    onMouseEnter: e => {
        e.currentTarget.style.backgroundColor = "var(--bg-tertiary)";
    },
    onMouseLeave: e => {
        e.currentTarget.style.backgroundColor = "transparent";
    },
    ...t
}));

DropdownMenuItem.displayName = l.displayName, a.forwardRef(({className: e, children: s, checked: a, ...t}, o) => r.jsxs(i, {
    ref: o,
    className: N("relative flex cursor-default select-none items-center rounded-sm py-1.5 pl-8 pr-2 text-sm outline-none transition-colors data-[disabled]:pointer-events-none data-[disabled]:opacity-50 focus:bg-accent focus:text-accent-foreground", e),
    checked: a,
    ...t,
    children: [ r.jsx("span", {
        className: "absolute left-2 flex h-3.5 w-3.5 items-center justify-center",
        children: r.jsx(m, {
            children: r.jsx(f, {
                className: "h-4 w-4"
            })
        })
    }), s ]
})).displayName = i.displayName, a.forwardRef(({className: e, children: s, ...a}, t) => r.jsxs(p, {
    ref: t,
    className: N("relative flex cursor-default select-none items-center rounded-sm py-1.5 pl-8 pr-2 text-sm outline-none transition-colors data-[disabled]:pointer-events-none data-[disabled]:opacity-50 focus:bg-accent focus:text-accent-foreground", e),
    ...a,
    children: [ r.jsx("span", {
        className: "absolute left-2 flex h-3.5 w-3.5 items-center justify-center",
        children: r.jsx(m, {
            children: r.jsx(y, {
                className: "h-2 w-2 fill-current"
            })
        })
    }), s ]
})).displayName = p.displayName, a.forwardRef(({className: e, inset: s, style: a, ...t}, o) => r.jsx(x, {
    ref: o,
    className: N("px-2 py-1.5 text-sm font-semibold", s && "pl-8", e),
    style: {
        color: "var(--text-secondary)",
        ...a
    },
    ...t
})).displayName = x.displayName, a.forwardRef(({className: e, style: s, ...a}, t) => r.jsx(u, {
    ref: t,
    className: N("-mx-1 my-1 h-px", e),
    style: {
        backgroundColor: "var(--border-color)",
        ...s
    },
    ...a
})).displayName = u.displayName;

export { DropdownMenu, DropdownMenuTrigger, DropdownMenuContent, DropdownMenuItem };