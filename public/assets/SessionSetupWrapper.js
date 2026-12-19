import { r as e, aS as t, aT as a, aU as s, aV as r, aW as i, aK as n, aC as o, b as c, y as l, aX as d, L as u, aR as m, aY as h, aZ as x, am as p, X as g } from "./vendor.js";

import b from "./SessionSetup.js";

import { useHaptics as v } from "./index.js";
import { getPlatformInfo as y } from "./platform.js";
import { unifiedResourceManager as w } from "./unified-resource-manager.js";

import { findAvailableSubjectResource as S, getSubjectResourceIds as I } from "./subjectDatabaseUtils.js";

import "./favoritesService.js";

import "./idUtils.js";

const SUBJECT_CARDS = [ {
    id: "Micro",
    name: "Microbiology",
    description: "Practice questions",
    icon: t,
    color: "text-pink-500",
    bgColor: "bg-pink-500/20"
}, {
    id: "Pharma",
    name: "Pharmacology",
    description: "Practice questions",
    icon: a,
    color: "text-red-500",
    bgColor: "bg-red-500/20"
}, {
    id: "Pathology",
    name: "Pathology",
    description: "Practice questions",
    icon: s,
    color: "text-purple-500",
    bgColor: "bg-purple-500/20"
}, {
    id: "Physiology",
    name: "Physiology",
    description: "Practice questions",
    icon: r,
    color: "text-blue-500",
    bgColor: "bg-blue-500/20"
}, {
    id: "Biochemistry",
    name: "Biochemistry",
    description: "Practice questions",
    icon: i,
    color: "text-green-500",
    bgColor: "bg-green-500/20"
}, {
    id: "Embryology",
    name: "Embryology",
    description: "Practice questions",
    icon: n,
    color: "text-orange-500",
    bgColor: "bg-orange-500/20"
}, {
    id: "Anatomy",
    name: "Anatomy",
    description: "Practice questions",
    icon: o,
    color: "text-cyan-500",
    bgColor: "bg-cyan-500/20"
} ], E = ({onSelectSubject: t, onBack: a, baseMode: s}) => {
    const i = v(), [D, $] = e.useState({}), R = y(), _ = R.isAndroid || R.isIOS, K = "qbank", z = e.useCallback(async () => {
        const e = {};
        for (const a of SUBJECT_CARDS) e[a.id] = {
            state: "checking"
        };
        $(e);
        let t = [];
        try {
            t = await w.getResources();
        } catch {
            t = [];
        }
        for (const a of SUBJECT_CARDS) try {
            const e = await S(a.id, K, r);
            if (e) {
                $(t => ({
                    ...t,
                    [a.id]: {
                        state: "available",
                        resourceId: e
                    }
                }));
                continue;
            }
            const s = I(a.id, K, r).find(e => t.some(t => t.id === e || t.name === e));
            $(e => ({
                ...e,
                [a.id]: {
                    state: s ? "available" : "unavailable",
                    resourceId: s
                }
            }));
        } catch {
            $(e => ({
                ...e,
                [a.id]: {
                    state: "unavailable"
                }
            }));
        }
    }, [ K, r ]);
    e.useEffect(() => {
        z();
    }, [ z ]);
    const O = e => {
        "available" === D[e]?.state ? (i.click(), t(e)) : i.click();
    }, H = "QBank", G = e => {
        switch (D[e.id]?.state || "checking") {
          case "checking":
            return c.jsx(u, {
                className: "w-6 h-6 text-[var(--text-tertiary)] animate-spin-smooth"
            });

          case "available":
            return c.jsx("div", {
                className: "w-10 h-10 flex items-center justify-center rounded-xl bg-[var(--bg-tertiary)] text-[var(--text-tertiary)] group-hover:text-[var(--accent-primary)] group-hover:bg-[var(--accent-primary)]/10 transition-all",
                children: c.jsx(m, {
                    className: "w-6 h-6 group-hover:translate-x-1 transition-transform"
                })
            });

          case "unavailable":
            return c.jsxs("div", {
                className: "flex items-center gap-2 px-3 py-2 rounded-xl bg-[var(--bg-tertiary)]/50 border border-[var(--border-color)] opacity-60",
                children: [ c.jsx(h, {
                    className: "w-4 h-4 text-[var(--text-tertiary)]"
                }), c.jsx("span", {
                    className: "text-xs text-[var(--text-tertiary)] font-bold uppercase tracking-wider",
                    children: "Locked"
                }) ]
            });

          default:
            return c.jsx(m, {
                className: "w-6 h-6 text-[var(--text-tertiary)] group-hover:text-[var(--accent-primary)] group-hover:translate-x-1 transition-all"
            });
        }
    }, X = e => {
        switch (D[e.id]?.state || "checking") {
          case "checking":
            return "Checking availability...";

          case "available":
            return e.description || "Practice questions";

          case "unavailable":
            return "Not available yet";

          default:
            return e.description;
        }
    };
    return c.jsxs("div", {
        className: "w-full max-w-4xl mx-auto px-4 py-8",
        children: [ c.jsxs("button", {
            onClick: () => {
                i.click(), a();
            },
            className: "flex items-center gap-2 text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition-colors mb-8 group",
            children: [ c.jsx("div", {
                className: "p-2 rounded-full bg-[var(--bg-secondary)] border border-[var(--border-color)] group-hover:border-[var(--accent-primary)] transition-all",
                children: c.jsx(d, {
                    className: "w-5 h-5"
                })
            }), c.jsx("span", {
                className: "font-bold tracking-tight",
                children: _ ? "Back" : "Return"
            }) ]
        }), c.jsx("div", {
            className: "bg-[var(--bg-secondary)] border border-[var(--border-color)] rounded-3xl p-6 mb-8 shadow-sm",
            children: c.jsxs("div", {
                className: "flex flex-col sm:flex-row sm:items-center justify-between gap-4",
                children: [ c.jsxs("div", {
                    children: [ c.jsx("h1", {
                        className: (_ ? "text-2xl" : "text-3xl md:text-4xl") + " font-black text-[var(--text-primary)] tracking-tight mb-2",
                        children: H
                    }), c.jsx("p", {
                        className: "text-[var(--text-secondary)] font-medium",
                        children: "Select a subject to begin your practice session"
                    }) ]
                }) ]
            })
        }), c.jsx("div", {
            className: "grid grid-cols-1 gap-4",
            children: SUBJECT_CARDS.map(e => {
                const t = e.icon, a = D[e.id]?.state || "checking", s = "available" === a;
                return c.jsx("div", {
                    className: "relative",
                    children: c.jsxs("div", {
                        role: "button",
                        tabIndex: 0,
                        onClick: () => O(e.id),
                        onKeyDown: t => {
                            "Enter" !== t.key && " " !== t.key || (t.preventDefault(), O(e.id));
                        },
                        "aria-disabled": "checking" === a || "unavailable" === a,
                        className: `w-full flex items-center ${_ ? "gap-3 p-4" : "gap-5 p-5"} bg-[var(--bg-secondary)] border-2 border-[var(--border-color)] rounded-2xl transition-all duration-300 group ${s ? "hover:border-[var(--accent-primary)] hover:shadow-xl hover:shadow-[var(--accent-primary)]/5 hover:-translate-y-1 cursor-pointer" : "opacity-80 cursor-not-allowed shadow-inner"}`,
                        children: [ c.jsx("div", {
                            className: `flex items-center justify-center ${_ ? "w-12 h-12 rounded-xl" : "w-14 h-14 rounded-2xl"} ${e.bgColor} shadow-sm group-hover:scale-105 transition-transform duration-300 flex-shrink-0`,
                            children: c.jsx(t, {
                                className: `${_ ? "w-6 h-6" : "w-7 h-7"} ${e.color}`
                            })
                        }), c.jsxs("div", {
                            className: "flex-1 text-left min-w-0",
                            children: [ c.jsx("h3", {
                                className: (_ ? "text-base" : "text-xl") + " font-black text-[var(--text-primary)] leading-none mb-1.5 truncate",
                                children: e.name
                            }), c.jsx("p", {
                                className: "text-sm font-semibold text-[var(--text-secondary)] truncate opacity-80",
                                children: X(e)
                            }) ]
                        }), c.jsx("div", {
                            className: "flex-shrink-0",
                            children: G(e)
                        }) ]
                    })
                }, e.id);
            })
        }) ]
    });
}, SessionSetupWrapper = ({onStart: t, onBack: a, baseMode: s, token: r, onLogout: i, completedCaseIds: o = []}) => {
    const [l, d] = e.useState("subject-selection"), [u, m] = e.useState(null);
    return "subject-selection" === l ? c.jsx(E, {
        onSelectSubject: e => {
            m(e), d("configure-quiz");
        },
        onBack: a,
        baseMode: s
    }) : c.jsx(b, {
        onStart: t,
        onBack: () => {
            d("subject-selection"), m(null);
        },
        baseMode: s,
        token: r,
        onLogout: i,
        completedCaseIds: o,
        preSelectedSubject: u
    });
};

export { SessionSetupWrapper as default };
