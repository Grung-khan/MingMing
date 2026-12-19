// ----------------------------------------------------------------
// SessionSetup.js — Quiz session setup screen
// ----------------------------------------------------------------
// Session setup UI for configuring quiz parameters: subject selection,
// difficulty, session length, and review options.
//
// Exports: default (SessionSetup)
// Imports: vendor.js (React), index.js (state/hooks), idUtils.js
// Used by: App router, navigation system
// ----------------------------------------------------------------

import { R as e, r, b as t, B as s, a_ as a, a9 as i, X as o } from "./vendor.js";

import { useHaptics as l } from "./index.js";
import { Z_LAYER } from "./constants.js";

import "./idUtils.js";

const DEFAULT_FILTERS = {
    subject: "Micro",
    category: [ "All" ],
    subcategory: [ "All" ],
    difficulty: [ "All" ]
}, SUBJECT_SUBCATEGORIES = {
    Bacteria: [ "Basic Bacteriology", "Gram Positive Cocci", "Gram Positive Bacilli", "Gram Negative Cocci", "Gram Negative Bacilli - Enteric Tract", "Gram Negative Bacilli - Respiratory Tract", "Gram Negative Bacilli - Zoonotics", "Branching Filamentous Rods", "Acid-Fast", "Spirochete", "Atypical" ],
    Virus: [ "DNA Virus", "RNA Virus" ],
    Fungus: [ "Dermatophytes", "General", "Opportunistic Fungi", "Systemic Mycoses" ],
    Parasite: [ "CNS Infections", "Cestodes", "Ectoparasites", "GI Infections", "General", "Hematologic Infections", "Nematodes", "STI", "Trematodes", "Visceral Infections" ],
    "Foundational Principles": [ "Bacteriology", "Virology", "Mycology", "Parasitology", "Immunology", "Pharmacology" ],
    "GIT Drugs": [ "Anti-diarrheal", "Anti-emetic", "Proton Pump Inhibitors", "H2 Blockers", "Laxatives", "Anti-spasmodics" ],
    "CVS Drugs": [ "ACE Inhibitors", "Beta Blockers", "Calcium Channel Blockers", "Diuretics", "Anti-arrhythmics", "Statins" ],
    "CNS Drugs": [ "Antidepressants", "Antipsychotics", "Anxiolytics", "Anticonvulsants", "Anti-Parkinson", "Sedatives" ],
    "Respiratory Drugs": [ "Bronchodilators", "Corticosteroids", "Antihistamines", "Decongestants", "Antitussives", "Mucolytics" ],
    "Endocrine Drugs": [ "Insulin", "Oral Hypoglycemics", "Thyroid Hormones", "Corticosteroids", "Sex Hormones", "Growth Hormones" ],
    Antimicrobials: [ "Antibiotics", "Antivirals", "Antifungals", "Antiparasitics", "Antiseptics", "Disinfectants" ],
    Analgesics: [ "NSAIDs", "Opioids", "Local Anesthetics", "Muscle Relaxants", "Migraine Drugs", "Topical Analgesics" ],
    Immunosuppressants: [ "Corticosteroids", "Calcineurin Inhibitors", "Antimetabolites", "Monoclonal Antibodies", "mTOR Inhibitors", "Alkylating Agents" ]
}, SessionSetup = e.memo(({onStart: e, onBack: h, baseMode: f, completedCaseIds: j = [], preSelectedSubject: N}) => {
    const A = l(), [w, M] = r.useState({
        ...DEFAULT_FILTERS,
        subject: N || "Micro",
        questionCount: 10,
        questionMode: "all"
    }), [C, S] = r.useState([ "All" ]), [k, q] = r.useState(null), [P] = r.useState("random"), [D, I] = r.useState(null), [, B] = r.useState(!1), [F, T] = r.useState(null);
    r.useEffect(() => {
        if (w.category && 1 === w.category.length && "All" !== w.category[0] && w.category[0] in SUBJECT_SUBCATEGORIES) {
            const e = w.category[0], r = SUBJECT_SUBCATEGORIES[e];
            r && S([ "All", ...r ]);
        } else if (w.category?.includes("All") || !w.category || 0 === w.category.length) S([ "All" ]); else {
            const e = new Set([ "All" ]);
            w.category.forEach(r => {
                if ("All" !== r && r in SUBJECT_SUBCATEGORIES) {
                    const t = SUBJECT_SUBCATEGORIES[r];
                    t && t.forEach(r => e.add(r));
                }
            }), S(Array.from(e));
        }
    }, [ w.category ]), r.useEffect(() => {
        k && q(null);
    }, [ w, k ]);
    const E = r.useCallback(async () => {
        I(null);
    }, []);
    r.useEffect(() => {
        E();
    }, [ E ]);
    const G = r.useMemo(() => {
        return D !== null ? D : 0;
    }, [ D ]), V = (e, r) => {
        M(t => {
            const s = {
                ...t,
                [e]: r
            };
            return "subject" === e ? (s.category = [ "All" ], s.subcategory = [ "All" ]) : "category" === e && (s.subcategory = [ "All" ]), 
            s;
        });
    }, L = (e, r, t) => {
        if ("All" === r) t([ "All" ]); else {
            let s;
            e.includes("All") ? s = [ r ] : e.includes(r) ? (s = e.filter(e => e !== r), 0 === s.length && (s = [ "All" ])) : s = [ ...e, r ], 
            t(s);
        }
    }, R = "Micro" === w.subject ? [ "All", "Bacteria", "Virus", "Fungus", "Parasite", "Foundational Principles" ] : "Pharma" === w.subject ? [ "All", "GIT Drugs", "CVS Drugs", "CNS Drugs", "Respiratory Drugs", "Endocrine Drugs", "Antimicrobials", "Analgesics", "Immunosuppressants" ] : [ "All", "Bacteria", "Virus", "Fungus", "Parasite", "Foundational Principles" ];
    return t.jsx(t.Fragment, {
        children: t.jsxs("div", {
            className: "w-full max-w-4xl mx-auto px-4 py-6",
            children: [ t.jsxs("button", {
                onClick: async () => {
                    A.click(), await new Promise(e => setTimeout(e, 100)), h();
                },
                className: "flex items-center gap-2 text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition-colors mb-6",
                children: [ t.jsx("svg", {
                    className: "w-5 h-5",
                    fill: "none",
                    stroke: "currentColor",
                    viewBox: "0 0 24 24",
                    children: t.jsx("path", {
                        strokeLinecap: "round",
                        strokeLinejoin: "round",
                        strokeWidth: 2,
                        d: "M15 19l-7-7 7-7"
                    })
                }), t.jsx("span", {
                    className: "font-medium",
                    children: "Back to Subjects"
                }) ]
            }), t.jsx("h1", {
                className: "text-2xl md:text-3xl font-bold text-[var(--text-primary)] mb-2",
                children: "Configure Quiz"
            }), t.jsxs("p", {
                className: "text-[var(--text-secondary)] mb-6",
                children: [ "Subject:", " ", t.jsx("span", {
                    className: "text-[var(--accent-primary)] font-semibold",
                    children: (Q = w.subject, {
                        Micro: "Microbiology",
                        Pharma: "Pharmacology",
                        Pathology: "Pathology",
                        Physiology: "Physiology",
                        Biochemistry: "Biochemistry",
                        Embryology: "Embryology",
                        Anatomy: "Anatomy"
                    }[Q] || Q)
                }) ]
            }), k && t.jsx("div", {
                className: "mb-6 p-4 rounded-lg border " + ("error" === k.type ? "bg-red-500/10 border-red-500/30 text-red-400" : "warning" === k.type ? "bg-yellow-500/10 border-yellow-500/30 text-yellow-400" : "bg-blue-500/10 border-blue-500/30 text-blue-400"),
                children: t.jsxs("div", {
                    className: "flex items-center justify-between",
                    children: [ t.jsxs("div", {
                        className: "flex items-center",
                        children: [ t.jsx("span", {
                            className: "mr-2",
                            children: "error" === k.type ? "❌" : "warning" === k.type ? "⚠️" : "ℹ️"
                        }), t.jsx("span", {
                            children: k.message
                        }) ]
                    }), t.jsx("button", {
                        onClick: () => q(null),
                        className: "px-3 py-1 text-sm border border-current rounded hover:bg-white/10",
                        children: "Dismiss"
                    }) ]
                })
            }), t.jsxs("div", {
                className: "bg-[var(--bg-secondary)] border border-[var(--border-color)] rounded-2xl p-5 mb-6",
                children: [ t.jsxs("div", {
                    className: "flex items-center gap-2 mb-4",
                    children: [ t.jsx("svg", {
                        className: "w-5 h-5 text-[var(--accent-primary)]",
                        fill: "none",
                        stroke: "currentColor",
                        viewBox: "0 0 24 24",
                        children: t.jsx("path", {
                            strokeLinecap: "round",
                            strokeLinejoin: "round",
                            strokeWidth: 2,
                            d: "M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z"
                        })
                    }), t.jsx("h2", {
                        className: "text-lg font-bold text-[var(--text-primary)]",
                        children: "Filter Status"
                    }) ]
                }), t.jsx("div", {
                    className: "grid grid-cols-2 md:grid-cols-4 gap-3",
                    children: t.jsx("button", {
                        onClick: () => V("questionMode", "all"),
                        className: "px-4 py-3 rounded-lg font-medium transition-all bg-[var(--accent-primary)] text-white",
                        children: "All"
                    })
                }) ]
            }), t.jsxs("div", {
                className: "bg-[var(--bg-secondary)] border border-[var(--border-color)] rounded-2xl p-5 mb-6",
                children: [ t.jsxs("div", {
                    className: "flex items-center justify-between mb-4",
                    children: [ t.jsxs("div", {
                        className: "flex items-center gap-2",
                        children: [ t.jsx("svg", {
                            className: "w-5 h-5 text-[var(--accent-primary)]",
                            fill: "none",
                            stroke: "currentColor",
                            viewBox: "0 0 24 24",
                            children: t.jsx("path", {
                                strokeLinecap: "round",
                                strokeLinejoin: "round",
                                strokeWidth: 2,
                                d: "M3 4a1 1 0 011-1h16a1 1 0 011 1v2.586a1 1 0 01-.293.707l-6.414 6.414a1 1 0 00-.293.707V17l-4 4v-6.586a1 1 0 00-.293-.707L3.293 7.293A1 1 0 013 6.586V4z"
                            })
                        }), t.jsx("h2", {
                            className: "text-lg font-bold text-[var(--text-primary)]",
                            children: "INCLUDE QUESTIONS FROM"
                        }) ]
                    }), t.jsxs("span", {
                        className: "px-2 py-1 text-xs font-medium bg-[var(--accent-primary)] text-white rounded-full",
                        children: [ G, " ", "questions" ]
                    }) ]
                }), t.jsxs("div", {
                    className: "grid grid-cols-1 md:grid-cols-2 gap-3",
                    children: [ t.jsxs("div", {
                        className: "flex items-center justify-between p-4 rounded-xl border cursor-pointer transition-all " + (w.category?.includes("All") ? "border-[var(--border-color)] bg-[var(--bg-primary)] hover:border-[var(--text-secondary)]" : "border-2 border-[var(--accent-primary)] bg-[var(--bg-primary)]"),
                        onClick: () => T("category"),
                        children: [ t.jsxs("div", {
                            className: "flex items-center gap-3",
                            children: [ t.jsx("div", {
                                className: "w-6 h-6 rounded border-2 flex items-center justify-center " + (w.category?.includes("All") ? "border-[var(--text-secondary)]" : "border-[var(--accent-primary)] bg-[var(--accent-primary)]"),
                                children: !w.category?.includes("All") && t.jsx(s, {
                                    className: "w-4 h-4 text-white"
                                })
                            }), t.jsxs("div", {
                                children: [ t.jsx("div", {
                                    className: "font-semibold text-[var(--text-primary)]",
                                    children: "Category"
                                }), t.jsx("div", {
                                    className: "text-sm text-[var(--text-secondary)]",
                                    children: w.category?.includes("All") ? "All categories" : 1 === w.category?.length ? w.category[0] : `${w.category?.length} selected`
                                }) ]
                            }) ]
                        }), t.jsx("button", {
                            className: "p-2 rounded-lg hover:bg-[var(--bg-tertiary)] transition-colors",
                            onClick: e => {
                                e.stopPropagation(), T("category");
                            },
                            children: t.jsx(a, {
                                className: "w-5 h-5 text-[var(--text-secondary)]"
                            })
                        }) ]
                    }), t.jsxs("div", {
                        className: "flex items-center justify-between p-4 rounded-xl border cursor-pointer transition-all " + (w.subcategory?.includes("All") ? "border-[var(--border-color)] bg-[var(--bg-primary)] hover:border-[var(--text-secondary)]" : "border-2 border-[var(--accent-primary)] bg-[var(--bg-primary)]"),
                        onClick: () => T("subcategory"),
                        children: [ t.jsxs("div", {
                            className: "flex items-center gap-3",
                            children: [ t.jsx("div", {
                                className: "w-6 h-6 rounded border-2 flex items-center justify-center " + (w.subcategory?.includes("All") ? "border-[var(--text-secondary)]" : "border-[var(--accent-primary)] bg-[var(--accent-primary)]"),
                                children: !w.subcategory?.includes("All") && t.jsx(s, {
                                    className: "w-4 h-4 text-white"
                                })
                            }), t.jsxs("div", {
                                children: [ t.jsx("div", {
                                    className: "font-semibold text-[var(--text-primary)]",
                                    children: "Subcategory"
                                }), t.jsx("div", {
                                    className: "text-sm text-[var(--text-secondary)]",
                                    children: w.subcategory?.includes("All") ? "All subcategories" : 1 === w.subcategory?.length ? w.subcategory[0] : `${w.subcategory?.length} selected`
                                }) ]
                            }) ]
                        }), t.jsx("button", {
                            className: "p-2 rounded-lg hover:bg-[var(--bg-tertiary)] transition-colors",
                            onClick: e => {
                                e.stopPropagation(), T("subcategory");
                            },
                            children: t.jsx(a, {
                                className: "w-5 h-5 text-[var(--text-secondary)]"
                            })
                        }) ]
                    }), t.jsxs("div", {
                        className: "flex items-center justify-between p-4 rounded-xl border cursor-pointer transition-all " + (C.length > 1 && !w.subcategory?.includes("All") ? "border-2 border-[var(--accent-primary)] bg-[var(--bg-primary)]" : "border-[var(--border-color)] bg-[var(--bg-primary)] hover:border-[var(--text-secondary)]"),
                        onClick: () => T("subcategory"),
                        children: [ t.jsxs("div", {
                            className: "flex items-center gap-3",
                            children: [ t.jsx("div", {
                                className: "w-6 h-6 rounded border-2 flex items-center justify-center " + (C.length > 1 && !w.subcategory?.includes("All") ? "border-[var(--accent-primary)] bg-[var(--accent-primary)]" : "border-[var(--text-secondary)]"),
                                children: C.length > 1 && !w.subcategory?.includes("All") && t.jsx(s, {
                                    className: "w-4 h-4 text-white"
                                })
                            }), t.jsxs("div", {
                                children: [ t.jsx("div", {
                                    className: "font-semibold text-[var(--text-primary)]",
                                    children: "Topic"
                                }), t.jsx("div", {
                                    className: "text-sm text-[var(--text-secondary)]",
                                    children: C.length <= 1 ? "Select a category first" : w.subcategory?.includes("All") ? "All topics" : 1 === w.subcategory?.length ? w.subcategory[0] : `${w.subcategory?.length} selected`
                                }) ]
                            }) ]
                        }), t.jsx("button", {
                            className: "p-2 rounded-lg hover:bg-[var(--bg-tertiary)] transition-colors",
                            onClick: e => {
                                e.stopPropagation(), T("subcategory");
                            },
                            children: t.jsx(a, {
                                className: "w-5 h-5 text-[var(--text-secondary)]"
                            })
                        }) ]
                    }), " ", t.jsxs("div", {
                        className: "flex items-center justify-between p-4 rounded-xl border cursor-pointer transition-all " + (w.difficulty?.includes("All") ? "border-[var(--border-color)] bg-[var(--bg-primary)] hover:border-[var(--text-secondary)]" : "border-2 border-[var(--accent-primary)] bg-[var(--bg-primary)]"),
                        onClick: () => T("difficulty"),
                        children: [ t.jsxs("div", {
                            className: "flex items-center gap-3",
                            children: [ t.jsx("div", {
                                className: "w-6 h-6 rounded border-2 flex items-center justify-center " + (w.difficulty?.includes("All") ? "border-[var(--text-secondary)]" : "border-[var(--accent-primary)] bg-[var(--accent-primary)]"),
                                children: !w.difficulty?.includes("All") && t.jsx(s, {
                                    className: "w-4 h-4 text-white"
                                })
                            }), t.jsxs("div", {
                                children: [ t.jsx("div", {
                                    className: "font-semibold text-[var(--text-primary)]",
                                    children: "Difficulty"
                                }), t.jsx("div", {
                                    className: "text-sm text-[var(--text-secondary)]",
                                    children: w.difficulty?.includes("All") ? "All difficulties" : 1 === w.difficulty?.length ? w.difficulty[0] : `${w.difficulty?.length} selected`
                                }) ]
                            }) ]
                        }), t.jsx("button", {
                            className: "p-2 rounded-lg hover:bg-[var(--bg-tertiary)] transition-colors",
                            onClick: e => {
                                e.stopPropagation(), T("difficulty");
                            },
                            children: t.jsx(a, {
                                className: "w-5 h-5 text-[var(--text-secondary)]"
                            })
                        }) ]
                    }) ]
                }) ]
            }), F && i.createPortal(t.jsx("div", {
                className: `fixed inset-0 bg-black/60 backdrop-blur-sm flex items-center justify-center z-[${Z_LAYER.importModal}]`,
                onClick: () => T(null),
                children: t.jsxs("div", {
                    className: "bg-[var(--bg-secondary)] border border-[var(--border-color)] rounded-2xl w-full max-w-md max-h-[80vh] overflow-hidden shadow-2xl mx-4",
                    onClick: e => e.stopPropagation(),
                    children: [ t.jsxs("div", {
                        className: "flex items-center justify-between p-4 border-b border-[var(--border-color)]",
                        children: [ t.jsx("h3", {
                            className: "text-lg font-bold text-[var(--text-primary)]",
                            children: "category" === F ? "Pharma" === w.subject ? "Select Drug Category" : "Select Category" : "subcategory" === F ? "Pharma" === w.subject ? "Select Topic" : "Select Subcategory" : "Select Difficulty"
                        }), t.jsx("button", {
                            onClick: () => T(null),
                            className: "p-2 rounded-lg hover:bg-[var(--bg-tertiary)] transition-colors",
                            children: t.jsx(o, {
                                className: "w-5 h-5 text-[var(--text-secondary)]"
                            })
                        }) ]
                    }), t.jsx("div", {
                        className: "p-4 overflow-y-auto max-h-[60vh]",
                        children: t.jsxs("div", {
                            className: "space-y-2",
                            children: [ "category" === F && R.map(e => {
                                const r = w.category?.includes(e) || !1;
                                return t.jsxs("button", {
                                    onClick: () => {
                                        L(w.category || [], e, e => V("category", e));
                                    },
                                    className: "w-full flex items-center gap-3 p-3 rounded-xl transition-all " + (r ? "bg-[var(--accent-primary)]/20 border-2 border-[var(--accent-primary)]" : "bg-[var(--bg-tertiary)] border-2 border-transparent hover:border-[var(--text-secondary)]"),
                                    children: [ t.jsx("div", {
                                        className: "w-5 h-5 rounded border-2 flex items-center justify-center " + (r ? "border-[var(--accent-primary)] bg-[var(--accent-primary)]" : "border-[var(--text-secondary)]"),
                                        children: r && t.jsx(s, {
                                            className: "w-3 h-3 text-white"
                                        })
                                    }), t.jsx("span", {
                                        className: "text-[var(--text-primary)] font-medium",
                                        children: e
                                    }) ]
                                }, e);
                            }), "subcategory" === F && C.map(e => {
                                const r = w.subcategory?.includes(e) || !1;
                                return t.jsxs("button", {
                                    onClick: () => {
                                        L(w.subcategory || [], e, e => V("subcategory", e));
                                    },
                                    className: "w-full flex items-center gap-3 p-3 rounded-xl transition-all " + (r ? "bg-[var(--accent-primary)]/20 border-2 border-[var(--accent-primary)]" : "bg-[var(--bg-tertiary)] border-2 border-transparent hover:border-[var(--text-secondary)]"),
                                    children: [ t.jsx("div", {
                                        className: "w-5 h-5 rounded border-2 flex items-center justify-center " + (r ? "border-[var(--accent-primary)] bg-[var(--accent-primary)]" : "border-[var(--text-secondary)]"),
                                        children: r && t.jsx(s, {
                                            className: "w-3 h-3 text-white"
                                        })
                                    }), t.jsx("span", {
                                        className: "text-[var(--text-primary)] font-medium",
                                        children: e
                                    }) ]
                                }, e);
                            }), "difficulty" === F && [ "All", "Easy", "Moderate", "Hard" ].map(e => {
                                const r = w.difficulty?.includes(e) || !1;
                                return t.jsxs("button", {
                                    onClick: () => {
                                        L(w.difficulty || [], e, e => V("difficulty", e));
                                    },
                                    className: "w-full flex items-center gap-3 p-3 rounded-xl transition-all " + (r ? "bg-[var(--accent-primary)]/20 border-2 border-[var(--accent-primary)]" : "bg-[var(--bg-tertiary)] border-2 border-transparent hover:border-[var(--text-secondary)]"),
                                    children: [ t.jsx("div", {
                                        className: "w-5 h-5 rounded border-2 flex items-center justify-center " + (r ? "border-[var(--accent-primary)] bg-[var(--accent-primary)]" : "border-[var(--text-secondary)]"),
                                        children: r && t.jsx(s, {
                                            className: "w-3 h-3 text-white"
                                        })
                                    }), t.jsx("span", {
                                        className: "text-[var(--text-primary)] font-medium",
                                        children: e
                                    }) ]
                                }, e);
                            }) ]
                        })
                    }), t.jsx("div", {
                        className: "p-4 border-t border-[var(--border-color)]",
                        children: t.jsx("button", {
                            onClick: () => T(null),
                            className: "w-full py-3 bg-[var(--accent-primary)] text-white font-semibold rounded-xl hover:bg-[var(--accent-primary-hover)] transition-colors",
                            children: "Done"
                        })
                    }) ]
                })
            }), document.body), t.jsxs("div", {
                className: "bg-[var(--bg-secondary)] border border-[var(--border-color)] rounded-xl p-5 mb-6",
                children: [ t.jsx("h2", {
                    className: "text-lg font-bold text-[var(--text-primary)] mb-4",
                    children: "Session Settings"
                }), t.jsxs("div", {
                    className: "grid grid-cols-1 md:grid-cols-2 gap-4",
                    children: [ t.jsxs("div", {
                        children: [ t.jsx("label", {
                            className: "block text-sm font-medium text-[var(--text-secondary)] mb-2",
                            children: "Number of Questions"
                        }), t.jsx("input", {
                            type: "number",
                            value: w.questionCount || 10,
                            onChange: e => {
                                const r = parseInt(e.target.value) || 10, t = 10, s = Math.max(t, G), a = Math.max(t, Math.min(s, r));
                                V("questionCount", a);
                            },
                            min: 10,
                            max: Math.max(10, G),
                            className: "w-full bg-[var(--bg-tertiary)] border border-[var(--border-color)] text-[var(--text-primary)] rounded-lg p-3 transition focus:outline-none focus:ring-2 focus:ring-[var(--accent-primary)] focus:border-[var(--accent-primary)]"
                        }) ]
                    }) ]
                }) ]
            }), t.jsxs("button", {
                onClick: async () => {
                    A.click();
                    0 !== G ? e({
                        ...w,
                        questionCount: w.questionCount
                    }, P) : q({
                        message: "No questions match your current selection. Please adjust your filters.",
                        type: "error"
                    });
                },
                disabled: 0 === G,
                className: "w-full py-4 bg-[var(--accent-primary)] text-white font-bold rounded-xl hover:bg-[var(--accent-primary-hover)] transition-all duration-300 disabled:opacity-50 disabled:cursor-not-allowed text-lg",
                children: [ "Start Quiz (", G, " available)" ]
            }), 0 === G && t.jsx("div", {
                className: "mt-4 p-4 bg-yellow-500/10 border border-yellow-500/30 rounded-lg",
                children: t.jsx("p", {
                    className: "text-yellow-500 text-center text-sm",
                    children: "⚠️ No questions match your current filter selection. Try adjusting your filters."
                })
            }) ]
        })
    });
    var Q;
});

SessionSetup.displayName = "SessionSetup";

export { SessionSetup as default };