// ----------------------------------------------------------------
// HomeScreen.js — Home screen with navigation cards
// ----------------------------------------------------------------
// Landing page displaying navigation cards for Libraries, Qbanks,
// Flashcards, and other study modes. Each card shows an icon,
// description, and routes to the corresponding page via PageType.
//
// Exports: default (HomeScreen)
// Imports: vendor.js (React, Lucide icons),
//          index.js (PageType, useSettings)
// Used by: App router, initial navigation
// ----------------------------------------------------------------

import { aN as Layers, aO as ArrowRight, r as React, b as jsxRuntime, aR as ChevronRight, c1 as NotebookIcon, X as XIcon, aK as BrainIcon, z as StethoscopeIcon } from "./vendor.js";

import { NAV_MODES as PageType, offlineSession as useSettings } from "./index.js";

import { LibraryBookIcon, QbankBrainIcon } from "./shared-components.js";
import { readQuickResume, dismissQuickResume } from "./quick-resume.js";

const homeCards = [ {
    id: PageType.ArticleReview,
    name: "Libraries",
    Icon: LibraryBookIcon,
    iconSize: "w-5 h-5",
    description: "Access medical textbooks, drug references, and comprehensive resources.",
    detailDescription: "Explore medical textbooks, drug references, clinical guidelines, and reference materials. Build deep, lasting understanding.",
    gradient: "from-emerald-500/10 via-teal-500/10 to-emerald-600/10",
    iconColor: "text-[var(--accent-primary)]"
}, {
    id: PageType.Qbanks,
    name: "Qbanks",
    Icon: QbankBrainIcon,
    iconSize: "w-5 h-5",
    description: "Solve question banks for professional medical exams.",
    detailDescription: "Practice with any question bank you import. Customize your study sessions and track your progress.",
    gradient: "from-amber-500/10 via-orange-500/10 to-amber-600/10",
    iconColor: "text-[var(--accent-primary)]"
}, {
    id: PageType.CCS,
    name: "Clinical Case Simulations",
    Icon: StethoscopeIcon,
    iconSize: "w-5 h-5",
    description: "USMLE Step 3 Style CCS Exams.",
    detailDescription: "Manage a simulated patient: take history and examine, write free-text orders, review the chart, move locations, and get a full debrief.",
    gradient: "from-teal-500/10 via-cyan-500/10 to-emerald-600/10",
    iconColor: "text-[var(--accent-primary)]"
}, {
    id: PageType.Flashcards,
    name: "Flashcards",
    Icon: Layers,
    iconSize: "w-5 h-5",
    description: "Review and master concepts with spaced repetition cards.",
    detailDescription: "Build lasting memory with interactive flashcards using proven spaced repetition algorithms to optimize retention.",
    gradient: "from-rose-500/10 via-red-500/10 to-rose-600/10",
    iconColor: "text-[var(--accent-primary)]"
}, {
    id: PageType.Notebook,
    name: "Notebook",
    Icon: NotebookIcon,
    iconSize: "w-5 h-5",
    description: "Write, organise and revisit your own notes.",
    detailDescription: "Capture ideas while you study, organise them by topic and subtopic, and read them later in the article reader.",
    gradient: "from-sky-500/10 via-blue-500/10 to-indigo-500/10",
    iconColor: "text-[var(--accent-primary)]"
} ];

const HomeScreen = React.memo(({onStartSetup: onStartSetup, onQuickResume: onQuickResume}) => {
    const displayName = localStorage.getItem("MM_username") || "Dr. MingMing";
    const handleCardClick = (pageId) => {
        onStartSetup(pageId);
    };
    // One "Continue" card: the most recent resumable session and/or article
    // from the last five hours (see quick-resume.js).
    const [resume, setResume] = React.useState(null);
    React.useEffect(() => {
        let alive = true;
        readQuickResume().then(value => { if (alive) setResume(value); }).catch(() => {});
        return () => { alive = false; };
    }, []);
    const hasResume = !!(resume && (resume.session || resume.article));
    const dismissResume = () => {
        if (!resume) return;
        if (resume.session) dismissQuickResume("session", resume.session.stamp);
        if (resume.article) dismissQuickResume("article", resume.article.stamp);
        setResume(null);
    };
    const renderResumeItem = (item, Icon) => jsxRuntime.jsxs("button", {
        type: "button",
        className: "mm-qr-item",
        onClick: () => onQuickResume && onQuickResume(item),
        children: [ jsxRuntime.jsx("span", {
            className: "mm-qr-icon",
            children: jsxRuntime.jsx(Icon, { className: "w-4 h-4" })
        }), jsxRuntime.jsxs("span", {
            className: "mm-qr-text",
            children: [ jsxRuntime.jsx("span", {
                className: "mm-qr-title",
                children: item.title
            }), jsxRuntime.jsx("small", { children: item.kind === "session"
                ? [ item.bank, item.total ? `${item.answered}/${item.total} answered` : null, item.ago ].filter(Boolean).join(" · ")
                : [ item.library, item.ago ].filter(Boolean).join(" · ") }) ]
        }), jsxRuntime.jsx(ChevronRight, { className: "w-4 h-4 mm-qr-arrow" }) ]
    });
    const quickResumeCard = hasResume && jsxRuntime.jsxs("div", {
        key: "quick-resume",
        className: "mm-quick-resume" + (resume.session && resume.article ? " mm-quick-resume--two" : ""),
        children: [ jsxRuntime.jsxs("div", {
            className: "mm-qr-list",
            children: [ resume.session && renderResumeItem(resume.session, BrainIcon), resume.article && renderResumeItem(resume.article, LibraryBookIcon) ]
        }), jsxRuntime.jsx("button", {
            type: "button",
            className: "mm-qr-dismiss",
            "aria-label": "Dismiss continue",
            onClick: dismissResume,
            children: jsxRuntime.jsx(XIcon, { className: "w-3.5 h-3.5" })
        }) ]
    });
    return jsxRuntime.jsx("div", {
        className: "mm-home-screen flex flex-col items-center justify-start flex-1 w-full px-3 sm:px-4 md:px-6 lg:px-8 pt-1 pb-2 sm:pt-2 sm:pb-3 md:pt-3 md:pb-4 relative bg-[var(--bg-primary)] text-[var(--text-primary)]",
        children: [ jsxRuntime.jsx("div", {
            className: "absolute inset-0 pointer-events-none opacity-10 sm:opacity-15",
            children: jsxRuntime.jsx("div", {
                className: "w-full h-full",
                style: {
                    background: "radial-gradient(circle at center, var(--accent-primary), transparent)"
                }
            })
        }), jsxRuntime.jsx("div", {
            className: "mm-greeting-wrap text-center mb-3 sm:mb-4 md:mb-6 relative z-10 w-full max-w-4xl px-2",
            children: jsxRuntime.jsx("h1", {
                className: "mm-greeting text-xl sm:text-2xl md:text-3xl lg:text-5xl mb-2 sm:mb-3 text-[var(--text-primary)]",
                children: [ jsxRuntime.jsx("span", {
                    children: "Good Day, "
                }), jsxRuntime.jsx("span", {
                    className: "mm-greeting-name break-all sm:break-words",
                    children: displayName
                }) ]
            })
        }), hasResume && jsxRuntime.jsx("div", {
            className: "mm-quick-resume-row",
            children: quickResumeCard
        }), jsxRuntime.jsx("div", {
            className: "home-card-grid w-full max-w-6xl grid gap-3 sm:gap-4 md:gap-5 lg:gap-6 animate-scale-in relative z-10 px-1 sm:px-2 md:px-4",
            style: {
                gridTemplateColumns: "repeat(auto-fill, minmax(min(280px, 100%), 1fr))"
            },
            children: homeCards.map((card, index) => {
                return jsxRuntime.jsx("div", {
                    onClick: () => handleCardClick(card.id),
                    role: "button",
                    tabIndex: 0,
                    onKeyDown: event => {
                        "Enter" !== event.key && " " !== event.key || (event.preventDefault(), handleCardClick(card.id));
                    },
                    "aria-label": `Start ${card.name} mode`,
                    "data-tilt": "true",
                    className: "group relative p-4 sm:p-5 rounded-2xl transition-all duration-200 hover:-translate-y-1 hover:shadow-soft-lg text-left overflow-hidden bg-[var(--bg-secondary)]/85 backdrop-blur-md touch-pan-y cursor-pointer select-none focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-primary)]/40",
                    style: {
                        animationDelay: 100 * index + "ms",
                        WebkitTapHighlightColor: "transparent"
                    },
                    children: jsxRuntime.jsx("div", {
                        className: "relative z-10 flex flex-col h-full",
                        children: [ jsxRuntime.jsx("div", {
                            className: "flex items-center gap-3 mb-2.5",
                            children: [ jsxRuntime.jsx("div", {
                                className: `p-2.5 rounded-xl bg-gradient-to-br ${card.gradient} flex-shrink-0`,
                                children: jsxRuntime.jsx(card.Icon, {
                                    className: `${card.iconSize || "w-5 h-5"} ${card.iconColor || ""} md:group-hover:scale-110 transition-transform duration-300`
                                })
                            }), jsxRuntime.jsx("h3", {
                                className: "text-sm sm:text-base font-bold flex-1 text-[var(--text-primary)]",
                                children: card.name
                            }), jsxRuntime.jsx(ChevronRight, {
                                className: "w-4 h-4 flex-shrink-0 text-[var(--text-tertiary)] md:group-hover:text-[var(--text-primary)] md:group-hover:translate-x-1 transition-all duration-300"
                            }) ]
                        }), jsxRuntime.jsx("p", {
                            className: "text-xs sm:text-sm leading-relaxed text-[var(--text-secondary)] line-clamp-2 sm:line-clamp-none flex-grow",
                            children: card.description
                        }) ]
                    })
                }, card.id);
            })
        }) ]
    });
});

HomeScreen.displayName = "HomeScreen";

export { HomeScreen as default };
