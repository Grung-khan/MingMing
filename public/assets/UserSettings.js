// ----------------------------------------------------------------
// UserSettings.js — User settings and profile page
// ----------------------------------------------------------------
// Full user settings page with profile management, theme selection,
// AI configuration, device info display, and account controls.
// Uses Switch for toggles, geminiService for AI settings, and
// deviceDisplay for platform info.
//
// Exports: default (ProfilePage)
// Imports: vendor.js (React, Radix), index.js (state/hooks/services),
//          switch.js, geminiService.js, deviceDisplay.js
// Used by: App router, navigation system
// ----------------------------------------------------------------

const __vite__mapDeps = (i, m = __vite__mapDeps, d = m.f || (m.f = [ "./index.js", "./vendor.js", "./index.css" ])) => i.map(i => d[i]);

import { b as e, ad as t, aI as a, _ as s, r, U as i, B as n, X as o, bd as l, aB as c, E as d, H as m, ba as x, aZ as u, be as p, a9 as h, bf as v, a2 as g, C as b, y, L as f, ap as j, bg as w, a7 as N, bh as k, fileDown as FileDownIcon, fileUp as FileUpIcon, bj as S, a6 as E, bk as I, aQ as P, aX as D, bl as _, az as T, a8 as M, af as F, ae as U, ak as L, bm as R, bn as z, aA as B, al as $, R as O } from "./vendor.js";

import { assetUrl, useHaptics as J, LoadingScreen as ee, UPDATE_MESSAGES as pe, dataExportService as ve, cn as ge, offlineSession as be, initSoundSettings as je, DEFAULT_SOUND_SETTINGS as we, saveSoundSettings as Ne } from "./index.js";
import { unifiedResourceManager } from "./unified-resource-manager.js";
import { safeLocalStorage as X } from "./helpers.js";
import { LS_KEYS as ae, Z_LAYER } from "./constants.js";
import { logger as ne } from "./logger.js";
import { isElectron as ue, getElectronAPI as he } from "./platform.js";
import { importContentFonts, deleteContentFont, setContentFontEnabled, currentContentFont, listContentFonts, selectContentFont, previewFontFamily, releaseFontPreviewFaces } from "./index.js";
import { deleteDatabaseFile, storageBreakdown } from "./wasm-runtime.js";
import { readImportedResources, writeImportedResources } from "./unified-resource-manager.js";

import { listQbankIdentities, listReaderLibraries, readLibraryMap, setLibraryLink, clearLibraryLink, suggestLibraryFor } from "./qbank-library-map.js";

import { readAppearanceMap, setAppearanceLink, clearAppearanceLink, APPEARANCE_OPTIONS, DEFAULT_APPEARANCE } from "./qbank-appearance-map.js";

import { APP_THEMES, APP_THEME_FAMILIES } from "./app-themes.js";

import { getQbankSessionMaxQuestions, setQbankSessionMaxQuestions, DEFAULT_QBANK_SESSION_MAX_QUESTIONS, QBANK_SESSION_MAX_QUESTIONS_LIMIT, readTopicFilterEnabled, writeTopicFilterEnabled } from "./qbank-session-prefs.js";

import { readHighlightFullWords, writeHighlightFullWords, readHighlightToolbarLayout, writeHighlightToolbarLayout, HIGHLIGHT_TOOLBAR_LAYOUT, HIGHLIGHT_COLORS, readHighlightToolbarColors, writeHighlightToolbarColors, MAX_TOOLBAR_HIGHLIGHT_COLORS, isHexColor } from "./highlight-word.js";

import { readKeyboardCaretEnabled, writeKeyboardCaretEnabled, readSelectToHighlight, writeSelectToHighlight, readMulticolorCaret, writeMulticolorCaret } from "./keyboard-caret.js";
import { SHORTCUT_SECTIONS as ALL_SHORTCUT_SECTIONS } from "./app-shortcuts.js";

import { Switch as Ce } from "./switch.js";
import { TabPageHeader, TabSearchBar, BackButton } from "./shared-components.js";

import { geminiClient as Ae } from "./geminiService.js";

import { PROMPT_IDS, PROMPT_DEFINITIONS, getPromptTemplate, validatePromptTemplate, savePromptTemplate } from "./ai-prompt-registry.js";

import { getDeviceDisplayName as Se, getPlatformName as Ee, getPlatformIcon as Ie } from "./deviceDisplay.js";


function ApiKeysDialog({open: t, initialKeys: a, onSave: s, onClose: i}) {
    const [n, l] = r.useState([ ...a ]), [c, p] = r.useState({}), g = r.useRef(null);
    return r.useEffect(() => {
        t && l([ ...a ]);
    }, [ t, a ]), t ? h.createPortal(e.jsx("div", {
        ref: g,
        className: `fixed inset-0 z-[${Z_LAYER.importModal}] flex items-center justify-center`,
        style: {
            backgroundColor: "rgba(0,0,0,0.45)"
        },
        onClick: e => {
            e.target === g.current && i();
        },
        children: e.jsxs("div", {
            className: "relative w-full mx-4 rounded-2xl shadow-2xl overflow-hidden",
            style: {
                maxWidth: "480px",
                backgroundColor: "var(--bg-primary)",
                border: "1px solid var(--border-color)"
            },
            children: [ e.jsxs("div", {
                className: "flex items-center justify-between px-5 py-4",
                style: {
                    borderBottom: "1px solid var(--border-color)"
                },
                children: [ e.jsxs("div", {
                    className: "flex items-center gap-2.5",
                    children: [ e.jsx("div", {
                        className: "w-8 h-8 rounded-full bg-gradient-to-r from-blue-500 to-violet-500 flex items-center justify-center",
                        children: e.jsx(v, {
                            size: 15,
                            className: "text-white"
                        })
                    }), e.jsxs("div", {
                        children: [ e.jsx("h3", {
                            className: "text-sm font-bold",
                            style: {
                                color: "var(--text-primary)"
                            },
                            children: "Additional API Keys"
                        }), e.jsxs("p", {
                            className: "text-[11px]",
                            style: {
                                color: "var(--text-secondary)"
                            },
                            children: [ "Up to ", 4, " extra keys for rate-limit fallback" ]
                        }) ]
                    }) ]
                }), e.jsx("button", {
                    onClick: i,
                    className: "p-1.5 rounded-lg transition-colors",
                    style: {
                        color: "var(--text-secondary)"
                    },
                    onMouseEnter: e => e.currentTarget.style.backgroundColor = "var(--bg-secondary)",
                    onMouseLeave: e => e.currentTarget.style.backgroundColor = "transparent",
                    children: e.jsx(o, {
                        size: 18
                    })
                }) ]
            }), e.jsxs("div", {
                className: "px-5 py-4 space-y-3 max-h-[50vh] overflow-y-auto",
                children: [ e.jsx("p", {
                    className: "text-xs leading-relaxed",
                    style: {
                        color: "var(--text-secondary)"
                    },
                    children: "Adding multiple API keys helps avoid rate limits. When one key is throttled, the app automatically switches to the next available key."
                }), 0 === n.length && e.jsxs("div", {
                    className: "text-center py-6 rounded-xl",
                    style: {
                        backgroundColor: "var(--bg-secondary)"
                    },
                    children: [ e.jsx(v, {
                        size: 28,
                        className: "mx-auto mb-2",
                        style: {
                            color: "var(--text-secondary)",
                            opacity: .5
                        }
                    }), e.jsx("p", {
                        className: "text-xs",
                        style: {
                            color: "var(--text-secondary)"
                        },
                        children: "No additional keys yet. Click the button below to add one."
                    }) ]
                }), n.map((t, a) => e.jsxs("div", {
                    className: "flex items-center gap-2",
                    children: [ e.jsx("span", {
                        className: "text-[11px] font-bold shrink-0 w-5 h-5 rounded-full flex items-center justify-center",
                        style: {
                            backgroundColor: "var(--accent-primary)",
                            color: "#fff"
                        },
                        children: a + 2
                    }), e.jsxs("div", {
                        className: "relative flex-1",
                        children: [ e.jsx("input", {
                            type: c[a] ? "text" : "password",
                            value: t,
                            onChange: e => ((e, t) => {
                                const a = [ ...n ];
                                a[e] = t, l(a);
                            })(a, e.target.value),
                            placeholder: "AIzaSy...",
                            className: "w-full px-3 py-2 pr-11 rounded-lg text-sm outline-none transition-colors",
                            style: {
                                backgroundColor: "var(--bg-secondary)",
                                color: "var(--text-primary)",
                                border: "1px solid var(--border-color)"
                            },
                            onFocus: e => e.currentTarget.style.borderColor = "var(--accent-primary)",
                            onBlur: e => e.currentTarget.style.borderColor = "var(--border-color)"
                        }), e.jsx("button", {
                            onClick: () => p(e => ({
                                ...e,
                                [a]: !e[a]
                            })),
                            className: "absolute right-1 top-1/2 -translate-y-1/2 w-7 h-7 flex items-center justify-center rounded",
                            style: {
                                color: "var(--text-secondary)"
                            },
                            children: c[a] ? e.jsx(d, {
                                size: 14
                            }) : e.jsx(m, {
                                size: 14
                            })
                        }) ]
                    }), e.jsx("button", {
                        onClick: () => (e => {
                            l(n.filter((t, a) => a !== e)), p(t => {
                                const a = {
                                    ...t
                                };
                                return delete a[e], a;
                            });
                        })(a),
                        className: "p-1.5 rounded-lg transition-colors shrink-0",
                        style: {
                            color: "var(--incorrect, #ef4444)"
                        },
                        onMouseEnter: e => e.currentTarget.style.backgroundColor = "rgba(239,68,68,0.1)",
                        onMouseLeave: e => e.currentTarget.style.backgroundColor = "transparent",
                        title: "Remove this key",
                        children: e.jsx(u, {
                            size: 14
                        })
                    }) ]
                }, a)), n.length < 4 && e.jsxs("button", {
                    onClick: () => {
                        n.length < 4 && l([ ...n, "" ]);
                    },
                    className: "w-full flex items-center justify-center gap-1.5 py-2.5 rounded-xl text-xs font-medium transition-colors",
                    style: {
                        border: "1px dashed var(--border-color)",
                        color: "var(--accent-primary)"
                    },
                    onMouseEnter: e => e.currentTarget.style.backgroundColor = "var(--bg-secondary)",
                    onMouseLeave: e => e.currentTarget.style.backgroundColor = "transparent",
                    children: [ e.jsx(x, {
                        size: 14
                    }), "Add Key ", n.length + 2, " of 5" ]
                }) ]
            }), e.jsxs("div", {
                className: "flex items-center justify-end gap-2 px-5 py-3.5",
                style: {
                    borderTop: "1px solid var(--border-color)"
                },
                children: [ e.jsx("button", {
                    onClick: i,
                    className: "px-4 py-2 rounded-lg text-xs font-medium transition-colors",
                    style: {
                        color: "var(--text-secondary)"
                    },
                    onMouseEnter: e => e.currentTarget.style.backgroundColor = "var(--bg-secondary)",
                    onMouseLeave: e => e.currentTarget.style.backgroundColor = "transparent",
                    children: "Cancel"
                }), e.jsx("button", {
                    onClick: () => {
                        s(n.filter(e => e.trim().length > 0)), i();
                    },
                    className: "px-4 py-2 rounded-lg text-xs font-medium text-white transition-colors",
                    style: {
                        backgroundColor: "var(--accent-primary)"
                    },
                    children: "Save Keys"
                }) ]
            }) ]
        })
    }), document.body) : null;
}

// One editable AI prompt. The registry owns storage and validation; this card
// only edits a local draft and hands the final template to savePromptTemplate.
function PromptEditorCard({ id }) {
    const definition = PROMPT_DEFINITIONS[id];
    const fieldId = `ai-prompt-${id.replace(".", "-")}`;
    const bodyId = `${fieldId}-body`;
    const hintId = `${fieldId}-hint`;
    const errorId = `${fieldId}-errors`;
    const [draft, setDraft] = r.useState(() => getPromptTemplate(id));
    const [saved, setSaved] = r.useState(false);
    const [saveError, setSaveError] = r.useState("");
    const [expanded, setExpanded] = r.useState(false);
    const textareaRef = r.useRef(null);
    const pendingSelection = r.useRef(null);
    const validation = validatePromptTemplate(id, draft);
    const isModified = draft !== definition.defaultTemplate;
    // Restore the caret after a chip inserted text: the textarea is controlled,
    // so the cursor can only be placed once the new value has rendered.
    r.useEffect(() => {
        if (pendingSelection.current == null) return;
        const node = textareaRef.current, position = pendingSelection.current;
        pendingSelection.current = null;
        if (node) {
            node.focus();
            node.setSelectionRange(position, position);
        }
    }, [ draft ]);
    // Expanding always lands the caret in the editor. Collapsing never saves,
    // and a validation error keeps the editor open so it stays fixable.
    r.useEffect(() => {
        if (!expanded) return;
        const node = textareaRef.current;
        node && node.focus();
    }, [ expanded ]);
    const insertVariable = name => {
        const token = "{{" + name + "}}";
        const node = textareaRef.current;
        if (!node) {
            setDraft(current => current + token);
            return;
        }
        const start = node.selectionStart == null ? draft.length : node.selectionStart;
        const end = node.selectionEnd == null ? start : node.selectionEnd;
        setDraft(draft.slice(0, start) + token + draft.slice(end));
        pendingSelection.current = start + token.length;
    };
    const onChangeDraft = value => {
        setDraft(value);
        setSaved(false);
        setSaveError("");
    };
    const onSave = () => {
        const result = savePromptTemplate(id, draft);
        if (!result.ok) {
            setSaveError(result.error || "Could not save the prompt.");
            return;
        }
        setSaveError("");
        setSaved(true);
        setTimeout(() => setSaved(false), 2e3);
    };
    const onReset = () => {
        setDraft(definition.defaultTemplate);
        setSaved(false);
        setSaveError("");
    };
    return e.jsxs(SettingsCard, {
        title: definition.label,
        description: definition.description,
        icon: e.jsx("svg", {
            xmlns: "http://www.w3.org/2000/svg",
            width: "16",
            height: "16",
            viewBox: "0 0 24 24",
            fill: "none",
            stroke: "currentColor",
            strokeWidth: "2",
            strokeLinecap: "round",
            strokeLinejoin: "round",
            "aria-hidden": "true",
            children: e.jsx("path", { d: "M4 5h16M4 12h10M4 19h7" })
        }),
        collapsible: true,
        open: expanded,
        onOpenChange: setExpanded,
        bodyId,
        chevron: false,
        badge: e.jsxs(e.Fragment, {
            children: [ draft.length, " characters", " · ", isModified ? e.jsx("span", { children: "Modified" }) : e.jsx("span", { children: "Default" }) ]
        }),
        headerAction: e.jsx("button", {
            type: "button",
            className: "mm-btn mm-btn--sm",
            "aria-expanded": expanded,
            "aria-controls": bodyId,
            onClick: () => setExpanded(current => !current),
            children: expanded ? "Close" : "Edit"
        }),
        children: e.jsxs("div", {
            className: "space-y-3 max-w-lg",
            children: [ e.jsx("label", {
                htmlFor: fieldId,
                className: "block text-xs font-medium text-[var(--text-primary)]",
                children: "Prompt template"
            }), e.jsx("div", {
                className: "flex flex-wrap gap-1.5",
                children: definition.variables.map(variable => e.jsxs("button", {
                    type: "button",
                    title: variable.description,
                    "aria-label": `Insert {{${variable.name}}}${variable.required ? " (required)" : ""}: ${variable.description}`,
                    onClick: () => insertVariable(variable.name),
                    className: "text-[11px] px-2 py-0.5 rounded-full border transition-colors",
                    style: {
                        backgroundColor: "var(--bg-secondary)",
                        borderColor: "var(--border-color)",
                        color: variable.required ? "var(--accent-primary)" : "var(--text-primary)"
                    },
                    onMouseEnter: ev => { ev.currentTarget.style.borderColor = "var(--accent-primary)"; },
                    onMouseLeave: ev => { ev.currentTarget.style.borderColor = "var(--border-color)"; },
                    children: [ "{{", variable.name, "}}", variable.required ? " *" : "" ]
                }, variable.name))
            }), e.jsx("textarea", {
                ref: textareaRef,
                id: fieldId,
                value: draft,
                onChange: ev => onChangeDraft(ev.target.value),
                rows: 10,
                spellCheck: false,
                "aria-describedby": validation.ok ? hintId : `${hintId} ${errorId}`,
                "aria-invalid": validation.ok ? void 0 : true,
                className: "w-full min-h-[180px] resize-y px-3 py-2 rounded-lg text-xs leading-relaxed font-mono outline-none transition-colors",
                style: {
                    backgroundColor: "var(--bg-secondary)",
                    color: "var(--text-primary)",
                    border: "1px solid var(--border-color)"
                },
                onFocus: ev => { ev.currentTarget.style.borderColor = "var(--accent-primary)"; },
                onBlur: ev => { ev.currentTarget.style.borderColor = "var(--border-color)"; }
            }), e.jsx("p", {
                id: hintId,
                className: "text-[11px] leading-relaxed",
                style: {
                    color: "var(--text-secondary)"
                },
                children: "Click a variable to insert it at the cursor. Required variables are marked with *."
            }), validation.ok ? null : e.jsx("ul", {
                id: errorId,
                role: "alert",
                className: "text-[11px] leading-relaxed space-y-0.5 pl-4 list-disc",
                style: {
                    color: "var(--incorrect, #ef4444)"
                },
                children: validation.errors.map((error, index) => e.jsx("li", { children: error }, index))
            }), saveError ? e.jsx("p", {
                role: "alert",
                className: "text-[11px]",
                style: {
                    color: "var(--incorrect, #ef4444)"
                },
                children: saveError
            }) : null, e.jsxs("div", {
                className: "flex items-center gap-2",
                children: [ e.jsx("button", {
                    type: "button",
                    className: "mm-btn mm-btn--primary mm-btn--sm",
                    disabled: !validation.ok,
                    onClick: onSave,
                    children: saved ? "Saved ✓" : "Save"
                }), e.jsx("button", {
                    type: "button",
                    className: "mm-btn mm-btn--sm",
                    disabled: draft === definition.defaultTemplate,
                    onClick: onReset,
                    children: "Reset"
                }) ]
            }), e.jsx("p", {
                className: "text-[11px] leading-relaxed",
                style: {
                    color: "var(--text-secondary)"
                },
                children: "Reset only loads the default into the editor; press Save to apply it. Saving the default removes the stored override."
            }) ]
        })
    });
}

// Read-only summary of what the AI sends and what it never sends, plus the
// medical disclaimer. It lives in Settings -> AI below the AI features card:
// no toggle, no button, no storage.
const AiPrivacyCard = () => {
    return e.jsxs(SettingsCard, {
        title: "AI policy and data",
        description: "What leaves your device when you use AI.",
        icon: e.jsx(c, {
            size: 16
        }),
        children: e.jsxs("div", {
            className: "space-y-3 max-w-lg text-xs",
            children: [ e.jsxs("div", {
                children: [ e.jsx("div", {
                    className: "font-medium text-[var(--text-primary)]",
                    children: "May be sent"
                }), e.jsxs("ul", {
                    className: "list-disc pl-4 mt-1 space-y-0.5 leading-relaxed",
                    style: {
                        color: "var(--text-secondary)"
                    },
                    children: [ e.jsx("li", {
                        children: "The question stem, answer choices, correct answer, your answer and result, and the provided explanation."
                    }), e.jsx("li", {
                        children: "Lab/table text and attempt history."
                    }), e.jsx("li", {
                        children: "image attachments (only when Send question images is on)."
                    }), e.jsx("li", {
                        children: "Notes, only when you include them."
                    }), e.jsx("li", {
                        children: "Excerpts from the one library you select for that question bank."
                    }), e.jsx("li", {
                        children: "online search terms (only when Online sources is on)"
                    }) ]
                }) ]
            }), e.jsxs("div", {
                children: [ e.jsx("div", {
                    className: "font-medium text-[var(--text-primary)]",
                    children: "Never sent"
                }), e.jsxs("ul", {
                    className: "list-disc pl-4 mt-1 space-y-0.5 leading-relaxed",
                    style: {
                        color: "var(--text-secondary)"
                    },
                    children: [ e.jsx("li", {
                        children: "Other questions or banks, file paths, or API keys."
                    }), e.jsx("li", {
                        children: "A full library, or anything from a library you did not select."
                    }) ]
                }) ]
            }), e.jsx("p", {
                className: "leading-relaxed pt-1",
                style: {
                    borderTop: "1px solid var(--border-color)",
                    paddingTop: "0.5rem",
                    color: "var(--text-secondary)"
                },
                children: "Library grounding reads only the selected library through a read-only connection."
            }), e.jsx("p", {
                className: "text-[11px] leading-relaxed",
                style: {
                    color: "var(--text-secondary)",
                    opacity: 0.85
                },
                children: "AI-generated content can be wrong, incomplete, or outdated. It is for medical education and study only, not medical advice, diagnosis, or treatment. Always verify against the provided explanation, the source article, or a clinician."
            }) ]
        })
    });
};

function AiSettingsPanel() {
    // Write-only key field: `i` is the unsaved draft, never the stored key.
    // `keyConfigured` only records that the saved AI settings already hold one.
    const t = Ae.getSettings(), [a, s] = r.useState(t.enabled), [i, n] = r.useState(""), [keyConfigured, setKeyConfigured] = r.useState(!!t.apiKey), [l, h] = r.useState(t.additionalApiKeys ?? []), [v, g] = r.useState(!1), [b, y] = r.useState(!1), [f, j] = r.useState(!1), [w, N] = r.useState(!1), [persistExplanations, setPersistExplanations] = r.useState(!!t.persistExplanations), [libraryGrounding, setLibraryGrounding] = r.useState(t.libraryGrounding !== !1), [sendImages, setSendImages] = r.useState(t.sendImages !== !1), [independentReview, setIndependentReview] = r.useState(!!t.independentReview), [conciseExplanations, setConciseExplanations] = r.useState(!!t.conciseExplanations), [onlineSources, setOnlineSources] = r.useState(!!t.onlineSources), [autoSaveDigest, setAutoSaveDigest] = r.useState(() => X.getItem(ae.autoSaveDigest) === "1"), [preferredModel, setPreferredModel] = r.useState(t.preferredModel || ""), [modelOptions, setModelOptions] = r.useState(() => Ae.getModelOptions()), [refreshingModels, setRefreshingModels] = r.useState(!1), [modelRefreshNote, setModelRefreshNote] = r.useState(""), refreshModels = r.useCallback(async () => {
        setRefreshingModels(!0), setModelRefreshNote("");
        try {
            const discovered = await Ae.listRemoteModels(!0), merged = [ ...new Set([ ...Ae.getModelOptions(), ...discovered.map(model => model.id) ]) ];
            setModelOptions(merged), setModelRefreshNote(`${discovered.length} models`);
        } catch (error) {
            setModelRefreshNote(error instanceof Error ? error.message : "Could not load models.");
        } finally {
            setRefreshingModels(!1);
        }
    }, []), k = r.useCallback(e => {
        s(e), Ae.saveSettings({
            enabled: e,
            apiKey: Ae.getSettings().apiKey,
            additionalApiKeys: l
        });
    }, [ l ]), C = r.useCallback(() => {
        const e = i.trim();
        Ae.saveSettings({
            enabled: a,
            apiKey: e,
            additionalApiKeys: l
        }), n(""), setKeyConfigured(!!e), y(!0), setTimeout(() => y(!1), 2e3);
    }, [ a, i, l ]), A = r.useCallback(() => {
        // Clear only the primary key; the additional keys list is untouched.
        // AI stays enabled while another usable key remains.
        const e = l.some(e => e.trim().length > 10), t = e ? a : !1;
        n(""), setKeyConfigured(!1), y(!1), s(t), Ae.saveSettings({
            enabled: t,
            apiKey: "",
            additionalApiKeys: l
        });
    }, [ a, l ]), S = r.useCallback(e => {
        h(e), Ae.saveSettings({
            enabled: a,
            apiKey: Ae.getSettings().apiKey,
            additionalApiKeys: e
        });
    }, [ a ]), E = ((keyConfigured || i.trim().length > 10) ? 1 : 0) + l.filter(e => e.trim().length > 10).length;
    // The NCBI request goes through a Tauri-only Rust command, so the web build
    // can show the setting but not use it.
    const onlineSourcesAvailable = !!window.__TAURI__;
    return e.jsxs(e.Fragment, {
        children: [ e.jsxs(SettingsCard, {
        title: "AI features",
        description: "Gemini explanations and hints using your own API key.",
        icon: e.jsx(c, {
            size: 16
        }),
        children: [ e.jsxs("div", {
            className: "space-y-3 max-w-lg",
            children: [ e.jsxs("section", {
                className: "space-y-3",
                children: [ e.jsx("h4", {
                    className: "text-[11px] font-semibold uppercase tracking-wide",
                    style: {
                        color: "var(--text-secondary)",
                        margin: 0
                    },
                    children: "Connection"
                }), e.jsxs("div", {
                    className: "flex items-start justify-between gap-4",
                    children: [ e.jsx("div", {
                        className: "min-w-0",
                        children: e.jsx("label", {
                            htmlFor: "ai-setting-enabled",
                            className: "block text-[var(--text-primary)] font-medium cursor-pointer",
                            children: "Enable AI"
                        })
                    }), e.jsx("div", {
                        className: "shrink-0 ml-4",
                        children: e.jsx(Ce, {
                            id: "ai-setting-enabled",
                            checked: a,
                            onCheckedChange: k,
                            "aria-label": "Enable AI"
                        })
                    }) ]
                }), e.jsxs("div", {
                className: "space-y-2",
                children: [ e.jsxs("div", {
                    className: "flex items-center justify-between",
                    children: [ e.jsx("label", {
                        htmlFor: "ai-api-key",
                        className: "text-sm font-medium text-[var(--text-primary)]",
                        children: "Google Gemini API Key"
                    }), E > 0 && e.jsxs("span", {
                        className: "text-[10px] font-semibold px-2 py-0.5 rounded-full",
                        style: {
                            backgroundColor: "var(--accent-primary)",
                            color: "#fff",
                            opacity: .85
                        },
                        children: [ E, " key", E > 1 ? "s" : "", " active" ]
                    }) ]
                }), e.jsxs("div", {
                    className: "flex gap-2",
                    children: [ e.jsxs("div", {
                        className: "relative flex-1",
                        children: [ e.jsx("input", {
                            id: "ai-api-key",
                            type: v ? "text" : "password",
                            value: i,
                            onChange: e => {
                                n(e.target.value), y(!1);
                            },
                            placeholder: keyConfigured ? "Configured" : "AIzaSy...",
                            className: "w-full px-3 py-2 pr-12 rounded-lg text-sm outline-none transition-colors",
                            style: {
                                backgroundColor: "var(--bg-secondary)",
                                color: "var(--text-primary)",
                                border: "1px solid var(--border-color)"
                            },
                            onFocus: e => e.currentTarget.style.borderColor = "var(--accent-primary)",
                            onBlur: e => e.currentTarget.style.borderColor = "var(--border-color)"
                        }), e.jsx("button", {
                            onClick: () => g(!v),
                            "aria-label": v ? "Hide API key" : "Show API key",
                            "aria-pressed": v,
                            className: "absolute right-1.5 top-1/2 -translate-y-1/2 w-8 h-8 flex items-center justify-center rounded",
                            style: {
                                color: "var(--text-secondary)"
                            },
                            children: v ? e.jsx(d, {
                                size: 16
                            }) : e.jsx(m, {
                                size: 16
                            })
                        }) ]
                    }), e.jsxs("button", {
                        onClick: () => N(!0),
                        className: "shrink-0 w-10 h-10 flex items-center justify-center rounded-lg transition-colors relative",
                        style: {
                            backgroundColor: "var(--bg-secondary)",
                            border: "1px solid var(--border-color)",
                            color: "var(--accent-primary)"
                        },
                        onMouseEnter: e => e.currentTarget.style.borderColor = "var(--accent-primary)",
                        onMouseLeave: e => e.currentTarget.style.borderColor = "var(--border-color)",
                        title: "Manage additional API keys",
                        children: [ e.jsx(x, {
                            size: 18
                        }), l.length > 0 && e.jsx("span", {
                            className: "absolute -top-1.5 -right-1.5 w-4 h-4 rounded-full text-[9px] font-bold flex items-center justify-center",
                            style: {
                                backgroundColor: "var(--accent-primary)",
                                color: "#fff"
                            },
                            children: l.length
                        }) ]
                    }) ]
                }), e.jsxs("div", {
                    className: "flex items-center gap-2 pt-1",
                    children: [ e.jsx("button", {
                        onClick: C,
                        disabled: !i.trim(),
                        className: "px-3 py-1.5 rounded text-xs font-medium transition-colors disabled:opacity-50",
                        style: {
                            backgroundColor: "var(--accent-primary)",
                            color: "#ffffff"
                        },
                        children: b ? "Saved ✓" : "Save"
                    }), (keyConfigured || i) && e.jsxs("button", {
                        onClick: A,
                        title: "Remove the saved API key",
                        className: "flex items-center gap-1 px-3 py-1.5 rounded text-xs font-medium transition-colors",
                        style: {
                            color: "var(--incorrect, #ef4444)"
                        },
                        children: [ e.jsx(u, {
                            size: 12
                        }), "Clear key" ]
                    }) ]
                }), e.jsxs("div", {
                    className: "flex flex-wrap items-start justify-between gap-4 pt-3",
                    style: {
                        borderTop: "1px solid var(--border-color)"
                    },
                    children: [ e.jsxs("div", {
                        className: "min-w-0 flex-1",
                        children: [ e.jsx("div", {
                            className: "text-[var(--text-primary)] font-medium",
                            children: "AI model"
                        }), e.jsx("p", {
                            className: "text-[11px] leading-relaxed mt-0.5",
                            style: {
                                color: "var(--text-secondary)"
                            },
                            children: "Auto uses the fastest available model and falls back if one is rate-limited."
                        }) ]
                    }), e.jsxs("div", {
                        className: "flex min-w-0 max-w-full flex-col items-end gap-1 sm:ml-4",
                        children: [ e.jsxs("div", {
                            className: "flex w-full flex-wrap items-center justify-end gap-2 sm:w-auto",
                            children: [ e.jsxs("select", {
                                value: preferredModel,
                                onChange: event => {
                                    const next = event.target.value;
                                    setPreferredModel(next), Ae.saveSettings({
                                        preferredModel: next
                                    });
                                },
                                className: "mm-themed-select w-full rounded-lg px-2 py-1.5 text-xs sm:w-auto",
                                style: {
                                    maxWidth: "min(240px, 60vw)",
                                    overflow: "hidden",
                                    textOverflow: "ellipsis",
                                    whiteSpace: "nowrap"
                                },
                                "aria-label": "AI model",
                                children: [ e.jsx("option", {
                                    value: "",
                                    children: "Auto (recommended)"
                                }), preferredModel && !modelOptions.includes(preferredModel) && e.jsx("option", {
                                    value: preferredModel,
                                    children: preferredModel
                                }, `saved-${preferredModel}`), modelOptions.map(model => e.jsx("option", {
                                    value: model,
                                    children: model
                                }, model)) ]
                            }), e.jsx("button", {
                                onClick: refreshModels,
                                disabled: refreshingModels,
                                title: "Fetch the models this API key can use",
                                className: "px-2 py-1.5 rounded-lg text-xs font-medium transition-colors disabled:opacity-50",
                                style: {
                                    backgroundColor: "var(--bg-secondary)",
                                    border: "1px solid var(--border-color)",
                                    color: "var(--text-primary)"
                                },
                                children: refreshingModels ? "Refreshing…" : "Refresh"
                            }) ]
                        }), modelRefreshNote && e.jsx("span", {
                            className: "max-w-full break-words text-right text-[10px]",
                            style: {
                                color: "var(--text-secondary)"
                            },
                            children: modelRefreshNote
                        }) ]
                    }) ]
                }) ]
            }) ] }), e.jsxs("section", {
                className: "space-y-3",
                children: [ e.jsx("h4", {
                    className: "text-[11px] font-semibold uppercase tracking-wide",
                    style: {
                        color: "var(--text-secondary)",
                        margin: 0
                    },
                    children: "Grounding & privacy"
                }), e.jsxs("div", {
                    className: "flex items-start justify-between gap-4",
                    children: [ e.jsxs("div", {
                        className: "min-w-0",
                        children: [ e.jsx("label", {
                            htmlFor: "ai-setting-library-grounding",
                            className: "block text-[var(--text-primary)] font-medium cursor-pointer",
                            children: "Library grounding"
                        }), e.jsx("p", {
                            className: "text-[11px] leading-relaxed mt-0.5",
                            style: {
                                color: "var(--text-secondary)"
                            },
                            children: "When enabled for a question bank, the AI can read only the library you select there (AI tab -> library selector in a question bank). Retrieved library text is sent to Google Gemini with your question. No library text is sent while grounding is off."
                        }) ]
                    }), e.jsx("div", {
                        className: "shrink-0 ml-4",
                        children: e.jsx(Ce, {
                            id: "ai-setting-library-grounding",
                            checked: libraryGrounding,
                            onCheckedChange: next => {
                                setLibraryGrounding(next), Ae.saveSettings({
                                    libraryGrounding: next
                                });
                            },
                            "aria-label": "Library grounding"
                        })
                    }) ]
                }), e.jsxs("div", {
                    className: "flex items-start justify-between gap-4 pt-3",
                    style: {
                        borderTop: "1px solid var(--border-color)"
                    },
                    children: [ e.jsxs("div", {
                        className: "min-w-0",
                        children: [ e.jsx("label", {
                            htmlFor: "ai-setting-send-images",
                            className: "block text-[var(--text-primary)] font-medium cursor-pointer",
                            children: "Send question images"
                        }), e.jsx("p", {
                            className: "text-[11px] leading-relaxed mt-0.5",
                            style: {
                                color: "var(--text-secondary)"
                            },
                            children: "Attach question images to AI requests. Off sends text only. Images can cost more tokens."
                        }) ]
                    }), e.jsx("div", {
                        className: "shrink-0 ml-4",
                        children: e.jsx(Ce, {
                            id: "ai-setting-send-images",
                            checked: sendImages,
                            onCheckedChange: next => {
                                setSendImages(next), Ae.saveSettings({
                                    sendImages: next
                                });
                            },
                            "aria-label": "Send question images"
                        })
                    }) ]
                }), e.jsxs("div", {
                    className: "flex items-start justify-between gap-4 pt-3",
                    style: {
                        borderTop: "1px solid var(--border-color)"
                    },
                    children: [ e.jsxs("div", {
                        className: "min-w-0",
                        children: [ e.jsx("label", {
                            htmlFor: "ai-setting-online-sources",
                            className: "block text-[var(--text-primary)] font-medium cursor-pointer",
                            children: "Online sources (NCBI)"
                        }), e.jsx("p", {
                            className: "text-[11px] leading-relaxed mt-0.5",
                            style: {
                                color: "var(--text-secondary)"
                            },
                            children: "Let the AI search PubMed and PubMed Central. Off by default. Only derived search terms, the tool name, app version and a project contact email are sent to NCBI (US) - no libraries, files, notes, chat history or API keys. Do not search for patient identifiers."
                        }), !onlineSourcesAvailable && e.jsx("p", {
                            className: "text-[11px] leading-relaxed mt-0.5",
                            style: {
                                color: "var(--text-secondary)",
                                opacity: 0.85
                            },
                            children: "Online sources need the desktop or mobile app; the browser build cannot reach NCBI."
                        }) ]
                    }), e.jsx("div", {
                        className: "shrink-0 ml-4",
                        children: e.jsx(Ce, {
                            id: "ai-setting-online-sources",
                            checked: onlineSources,
                            onCheckedChange: next => {
                                setOnlineSources(next), Ae.saveSettings({
                                    onlineSources: next
                                });
                            },
                            disabled: !onlineSourcesAvailable,
                            "aria-label": "Online sources (NCBI)"
                        })
                    }) ]
                }) ]
            }) ]
        }) ]
    }), e.jsx(SettingsCard, {
        title: "AI explanations",
        description: "How the AI reviews and writes its explanations.",
        icon: e.jsx(c, {
            size: 16
        }),
        children: e.jsxs("div", {
            className: "space-y-3 max-w-lg",
            children: [ e.jsxs("div", {
                className: "flex items-center justify-between gap-4",
                children: [ e.jsxs("div", {
                    children: [ e.jsx("label", {
                        htmlFor: "ai-setting-independent-review",
                        className: "block text-[var(--text-primary)] font-medium cursor-pointer",
                        children: "Independent review"
                    }), e.jsx("div", {
                        className: "text-[var(--text-secondary)] text-sm",
                        children: independentReview ? "On" : "Off"
                    }), e.jsx("p", {
                        className: "text-[11px] leading-relaxed mt-0.5",
                        style: {
                            color: "var(--text-secondary)"
                        },
                        children: "The AI answers without seeing the marked answer, your answer, or the provided explanation. It relies on the question and the library you select. Applies to AI explanations and chat."
                    }) ]
                }), e.jsx("div", {
                    className: "shrink-0 ml-4",
                    children: e.jsx(Ce, {
                        id: "ai-setting-independent-review",
                        checked: independentReview,
                        onCheckedChange: next => {
                            setIndependentReview(next), Ae.saveSettings({
                                independentReview: next
                            });
                        },
                        "aria-label": "Independent review"
                    })
                }) ]
            }), e.jsxs("div", {
                className: "flex items-center justify-between gap-4 pt-3",
                style: {
                    borderTop: "1px solid var(--border-color)"
                },
                children: [ e.jsxs("div", {
                    children: [ e.jsx("label", {
                        htmlFor: "ai-setting-concise-explanations",
                        className: "block text-[var(--text-primary)] font-medium cursor-pointer",
                        children: "Short AI explanations"
                    }), e.jsx("div", {
                        className: "text-[var(--text-secondary)] text-sm",
                        children: conciseExplanations ? "On" : "Off"
                    }), e.jsx("p", {
                        className: "text-[11px] leading-relaxed mt-0.5",
                        style: {
                            color: "var(--text-secondary)"
                        },
                        children: "Aim for 120-180 words instead of 300-500, keeping the same structure, tone and teaching method. The educational objective and references stay."
                    }) ]
                }), e.jsx("div", {
                    className: "shrink-0 ml-4",
                    children: e.jsx(Ce, {
                        id: "ai-setting-concise-explanations",
                        checked: conciseExplanations,
                        onCheckedChange: next => {
                            setConciseExplanations(next), Ae.saveSettings({
                                conciseExplanations: next
                            });
                        },
                        "aria-label": "Short AI explanations"
                    })
                }) ]
            }) ]
        })
    }), e.jsx(SettingsCard, {
        title: "Saved AI output",
        description: "What the AI keeps after you leave a question.",
        icon: e.jsx(c, {
            size: 16
        }),
        children: e.jsxs("div", {
            className: "space-y-3 max-w-lg",
            children: [ e.jsxs("div", {
                className: "flex items-center justify-between gap-4",
                children: [ e.jsxs("div", {
                    children: [ e.jsx("label", {
                        htmlFor: "ai-setting-persist-explanations",
                        className: "block text-[var(--text-primary)] font-medium cursor-pointer",
                        children: "Save AI explanations"
                    }), e.jsx("div", {
                        className: "text-[var(--text-secondary)] text-sm",
                        children: persistExplanations ? "On" : "Off"
                    }), e.jsx("p", {
                        className: "text-[11px] leading-relaxed mt-0.5",
                        style: {
                            color: "var(--text-secondary)"
                        },
                        children: "Stores AI explanations inside each question bank's folder, in a separate file. Chat is never saved. Off by default."
                    }) ]
                }), e.jsx("div", {
                    className: "shrink-0 ml-4",
                    children: e.jsx(Ce, {
                        id: "ai-setting-persist-explanations",
                        checked: persistExplanations,
                        onCheckedChange: next => {
                            setPersistExplanations(next), Ae.saveSettings({
                                persistExplanations: next
                            });
                        },
                        "aria-label": "Save AI explanations"
                    })
                }) ]
            }), e.jsxs("div", {
                className: "flex items-center justify-between gap-4 pt-3",
                style: {
                    borderTop: "1px solid var(--border-color)"
                },
                children: [ e.jsxs("div", {
                    children: [ e.jsx("label", {
                        htmlFor: "ai-setting-auto-save-digest",
                        className: "block text-[var(--text-primary)] font-medium cursor-pointer",
                        children: "Save AI digests to notes"
                    }), e.jsx("div", {
                        className: "text-[var(--text-secondary)] text-sm",
                        children: autoSaveDigest ? "On" : "Off"
                    }), e.jsx("p", {
                        className: "text-[11px] leading-relaxed mt-0.5",
                        style: {
                            color: "var(--text-secondary)"
                        },
                        children: "Every wrong-answer digest is saved as a note when it finishes generating."
                    }) ]
                }), e.jsx("div", {
                    className: "shrink-0 ml-4",
                    children: e.jsx(Ce, {
                        id: "ai-setting-auto-save-digest",
                        checked: autoSaveDigest,
                        onCheckedChange: next => {
                            setAutoSaveDigest(next), next ? X.setItem(ae.autoSaveDigest, "1") : X.removeItem(ae.autoSaveDigest);
                        },
                        "aria-label": "Save AI digests to notes"
                    })
                }) ]
            }) ]
        })
    }), e.jsx(ApiKeysDialog, {
            open: w,
            initialKeys: l,
            onSave: S,
            onClose: () => N(!1)
        }), e.jsx(AiPrivacyCard, {}), e.jsx(PromptEditorCard, { id: PROMPT_IDS.CHAT_SYSTEM }), e.jsx(PromptEditorCard, { id: PROMPT_IDS.EXPLANATION_STYLE }), e.jsx("div", {
        className: "max-w-lg rounded-lg border p-3 text-xs leading-relaxed",
        style: {
            borderColor: "var(--border-color)",
            backgroundColor: "var(--bg-secondary)",
            color: "var(--text-secondary)"
        },
        children: "The walkthrough and flashcard prompts are internal and not editable."
    }) ]
    });
}

// Shared dialog behaviour: focus trap, Esc to close, restore focus and lock
// background scroll. Used by the settings modal, reset confirm and shortcuts.
const useDialogA11y = (open, onClose, ref) => {
    const closeRef = r.useRef(onClose);
    closeRef.current = onClose;
    r.useEffect(() => {
        if (!open || !ref) return;
        const node = ref.current;
        const previous = document.activeElement;
        const selector = 'a[href], button:not([disabled]), textarea, input, select, [tabindex]:not([tabindex="-1"])';
        const focusables = () => node ? Array.from(node.querySelectorAll(selector)).filter(el => !el.hasAttribute("disabled") && el.getClientRects().length) : [];
        const timer = setTimeout(() => {
            const items = focusables();
            (items[0] || node)?.focus?.();
        }, 0);
        const onKey = ev => {
            if ("Escape" === ev.key) {
                ev.preventDefault();
                closeRef.current && closeRef.current();
                return;
            }
            if ("Tab" !== ev.key || !node) return;
            const items = focusables();
            if (!items.length) {
                ev.preventDefault();
                node.focus?.();
                return;
            }
            const first = items[0], last = items[items.length - 1];
            ev.shiftKey && document.activeElement === first
                ? (ev.preventDefault(), last.focus())
                : !ev.shiftKey && document.activeElement === last && (ev.preventDefault(), first.focus());
        };
        document.addEventListener("keydown", onKey);
        const overflow = document.body.style.overflow;
        document.body.style.overflow = "hidden";
        return () => {
            clearTimeout(timer);
            document.removeEventListener("keydown", onKey);
            document.body.style.overflow = overflow;
            previous && previous.focus && previous.focus();
        };
    }, [ open, ref ]);
};

const SettingsModal = ({title, subtitle, onClose, children}) => {
    const dialogRef = r.useRef(null);
    useDialogA11y(!0, onClose, dialogRef);
    const node = e.jsx("div", {
        className: "mm-settings-modal-overlay",
        onMouseDown: ev => { if (ev.target === ev.currentTarget) onClose(); },
        children: e.jsxs("div", {
            ref: dialogRef,
            tabIndex: -1,
            className: "mm-settings-modal",
            role: "dialog",
            "aria-modal": "true",
            "aria-label": title,
            children: [ e.jsxs("div", {
                className: "mm-settings-modal-head",
                children: [ e.jsxs("div", {
                    children: [ e.jsx("h3", { children: title }), subtitle && e.jsx("p", { children: subtitle }) ]
                }), e.jsx("button", {
                    type: "button",
                    className: "mm-icon-btn",
                    onClick: onClose,
                    "aria-label": "Close",
                    children: e.jsx(o, { size: 16 })
                }) ]
            }), e.jsx("div", { className: "mm-settings-modal-body", children: children }), e.jsx("div", {
                className: "mm-settings-modal-foot",
                children: e.jsx("button", { type: "button", className: "mm-btn mm-btn--primary", onClick: onClose, children: "Done" })
            }) ]
        })
    });
    return "undefined" !== typeof document ? h.createPortal(node, document.body) : node;
};

// One shell for every settings panel. `collapsible` starts closed so long,
// resource-driven lists do not push the rest of the page away. `open` makes the
// state controlled, `bodyId` lets the header controls point at the body, and
// `chevron: false` leaves the toggle to a caller-supplied headerAction.
const SettingsCard = ({icon, title, description, tone, children, collapsible = !1, badge, headerAction, modalTitle, modalSummary, bare = !1, open: controlledOpen, onOpenChange, bodyId, chevron = !0}) => {
    const [uncontrolledOpen, setUncontrolledOpen] = r.useState(!collapsible);
    const isControlled = controlledOpen !== void 0;
    const open = isControlled ? controlledOpen : uncontrolledOpen;
    const setOpen = next => {
        const value = "function" == typeof next ? next(open) : next;
        isControlled || setUncontrolledOpen(value);
        onOpenChange && onOpenChange(value);
    };
    const [modalOpen, setModalOpen] = r.useState(!1);
    if (bare) return e.jsx("div", { className: "mm-settings-bare", children: children });
    const titleNode = e.jsxs(e.Fragment, {
        children: [ e.jsx("h2", {
            className: "mm-settings-card-title",
            children: title
        }), description && e.jsx("p", {
            className: "mm-settings-card-desc",
            children: description
        }) ]
    });
    const card = e.jsxs("section", {
        className: "mm-settings-card" + ("danger" === tone ? " is-danger" : ""),
        children: [ e.jsxs("div", {
            className: "mm-settings-card-head",
            children: [ e.jsx("span", {
                className: "mm-settings-card-icon",
                children: icon
            }), collapsible ? e.jsx("button", {
                type: "button",
                onClick: () => setOpen(v => !v),
                className: "mm-settings-card-headbtn",
                "aria-expanded": open,
                "aria-controls": bodyId,
                children: titleNode
            }) : e.jsx("div", { className: "mm-settings-card-headtext", children: titleNode }), badge != null && e.jsx("span", {
                className: "mm-settings-card-badge",
                children: badge
            }), headerAction, collapsible && chevron && e.jsx("button", {
                type: "button",
                onClick: () => setOpen(v => !v),
                className: "mm-settings-card-chevron",
                "aria-label": (open ? "Collapse " : "Expand ") + title,
                "aria-expanded": open,
                "aria-controls": bodyId,
                children: e.jsx("svg", {
                    width: 16, height: 16, viewBox: "0 0 24 24", fill: "none",
                    stroke: "currentColor", strokeWidth: 2, strokeLinecap: "round", strokeLinejoin: "round",
                    style: { transform: open ? "rotate(180deg)" : "rotate(0deg)", transition: "transform .15s ease" },
                    children: e.jsx("path", { d: "m6 9 6 6 6-6" })
                })
            }) ]
        }), (!collapsible || open) && e.jsx("div", {
            id: bodyId,
            className: "mm-settings-card-body",
            children: modalTitle ? e.jsxs("div", {
                className: "mm-settings-manage",
                children: [ e.jsx("span", {
                    className: "mm-settings-manage-summary",
                    children: modalSummary
                }), e.jsx("button", {
                    type: "button",
                    className: "mm-btn shrink-0",
                    onClick: () => setModalOpen(!0),
                    children: "Manage"
                }) ]
            }) : children
        }) ]
    });
    if (!modalTitle) return card;
    return e.jsxs(e.Fragment, {
        children: [ card, modalOpen && e.jsx(SettingsModal, {
            title: modalTitle,
            subtitle: description,
            onClose: () => setModalOpen(!1),
            children: children
        }) ]
    });
};

const DisplayNameCard = ({username: t}) => {
    const [a, s] = r.useState(() => localStorage.getItem("MM_username") || t || ""), [i, n] = r.useState(!1), l = J();
    return e.jsxs(SettingsCard, {
        title: "Display name",
        description: "The name the home screen greets you with.",
        icon: e.jsx("svg", {
            xmlns: "http://www.w3.org/2000/svg",
            width: "16",
            height: "16",
            viewBox: "0 0 24 24",
            fill: "none",
            stroke: "currentColor",
            strokeWidth: "2",
            strokeLinecap: "round",
            strokeLinejoin: "round",
            children: e.jsxs("g", {
                children: [ e.jsx("path", { d: "M19 21v-2a4 4 0 0 0-4-4H9a4 4 0 0 0-4 4v2" }), e.jsx("circle", { cx: "12", cy: "7", r: "4" }) ]
            })
        }),
        children: e.jsxs("div", {
            className: "flex gap-2",
            children: [ e.jsx("input", {
                type: "text",
                value: a,
                onChange: e => {
                    s(e.target.value), n(!1);
                },
                className: "flex-1 bg-[var(--bg-primary)] border border-[var(--border-color)] rounded-lg px-3 py-2 text-sm text-[var(--text-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--accent-primary)]",
                placeholder: "Enter your name"
            }), e.jsx("button", {
                onClick: () => {
                    const e = a.trim() || "Dr. MingMing";
                    try {
                        localStorage.setItem("MM_username", e), localStorage.setItem("mingMingUsername", e); // failure is logged in the catch
                        const t = JSON.parse(localStorage.getItem("MM_user_data") || "{}");
                        t.username = e, t.name = e, localStorage.setItem("MM_user_data", JSON.stringify(t)); // failure is logged in the catch
                    } catch (error) {
                        ne.error("Failed to save the user name", error, "UserSettings");
                        return;
                    }
                    s(e), n(!0), l.click(), setTimeout(() => n(!1), 2e3);
                },
                className: "px-4 py-2 bg-[var(--accent-primary)] text-white text-sm font-semibold rounded-lg hover:opacity-90 transition-opacity",
                children: i ? "Saved" : "Save"
            }) ]
        })
    });
};

const formatBytes = (b) => {
    if (!Number.isFinite(b) || b < 0) return "—";
    if (b < 1048576) return (b / 1024).toFixed(0) + " KB";
    if (b < 1073741824) return (b / 1048576).toFixed(1) + " MB";
    return (b / 1073741824).toFixed(2) + " GB";
};
const PwaStorageCard = () => {
    const [est, setEst] = r.useState(null);
    const [sizes, setSizes] = r.useState({});
    const [res, setRes] = r.useState([]);
    const [busy, setBusy] = r.useState("");
    const [err, setErr] = r.useState("");
    const [upd, setUpd] = r.useState(null);
    const [canInstall, setCanInstall] = r.useState(!1);
    const [installMsg, setInstallMsg] = r.useState("");
    r.useEffect(() => {
        const onReady = () => setCanInstall(!!window.__MM_PWA_UPDATE__?.canInstallPwa?.());
        onReady();
        window.addEventListener("mm-pwa-install-ready", onReady);
        return () => window.removeEventListener("mm-pwa-install-ready", onReady);
    }, []);
    const install = async () => {
        const api = window.__MM_PWA_UPDATE__;
        if (!api) return;
        if (await api.installPwa()) { setInstallMsg("Install requested — check your home screen."); return; }
        const ios = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
        setInstallMsg(ios
            ? "On iPhone/iPad: Safari → Share → Add to Home Screen. On Mac Safari: File → Add to Dock."
            : "Use your browser menu → Install app / Create shortcut. Some browsers (Firefox) do not offer PWA installation.");
    };
    const refresh = r.useCallback(async () => {
        try {
            if (navigator.storage && navigator.storage.estimate) setEst(await navigator.storage.estimate());
            setRes(readImportedResources());
            try { setSizes(await storageBreakdown()); } catch (_) {}
        } catch (e) { setErr(String(e && e.message || e)); }
    }, []);
    r.useEffect(() => { refresh(); }, [refresh]);
    const isWeb = !window.__TAURI__;
    if (!isWeb) return null;
    const used = est && est.usage || 0, quota = est && est.quota || 0;
    const pct = quota > 0 ? Math.min(100, Math.round(used / quota * 100)) : 0;
    const remove = async (id, name) => {
        if (!window.confirm("Delete '" + name + "' from browser storage? This cannot be undone.")) return;
        setBusy(id); setErr("");
        try {
            await deleteDatabaseFile(id);
            writeImportedResources(readImportedResources().filter((x) => String(x && (x.id || x.resourceId)) !== String(id)));
            if (window.__MM_CATALOG__ && window.__MM_CATALOG__.resetCatalogCache) window.__MM_CATALOG__.resetCatalogCache();
            await refresh();
        } catch (e) { setErr("Failed to delete: " + String(e && e.message || e)); }
        finally { setBusy(""); }
    };
    const checkUpdate = async () => {
        const api = window.__MM_PWA_UPDATE__;
        if (!api) { setErr("Web updater is not available in this build."); return; }
        const info = await api.checkPwaUpdate();
        if (!info) { setUpd("Could not check (offline or native build)."); return; }
        setUpd(info.available ? "New version v" + info.latest + " is available." : "You are up to date (v" + info.current + ").");
        if (info.available) api.showPwaUpdateBanner(info);
    };
    return e.jsxs(SettingsCard, {
        title: "Browser storage",
        description: "Space used by the web app and imported databases in this browser.",
        icon: e.jsx("svg", { xmlns: "http://www.w3.org/2000/svg", width: "16", height: "16", viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: "2", strokeLinecap: "round", strokeLinejoin: "round", children: e.jsxs("g", { children: [ e.jsx("path", { d: "M21 12a9 9 0 1 1-9-9c2.52 0 4.93 1 6.74 2.74L21 8" }), e.jsx("path", { d: "M21 3v5h-5" }) ] }) }),
        children: [
            e.jsxs("div", { className: "mb-4", children: [
                e.jsx("div", { className: "text-sm text-[var(--text-primary)] font-semibold mb-1", children: formatBytes(used) + " used of " + formatBytes(quota) + " browser quota" + (quota ? " (" + pct + "%)" : "") }),
                e.jsx("div", { className: "w-full h-2 rounded-full bg-[var(--bg-tertiary)] overflow-hidden", children: e.jsx("div", { className: "h-full rounded-full bg-[var(--accent-primary)] transition-all", style: { width: pct + "%" } }) }),
                e.jsx("p", { className: "mt-2 text-xs text-[var(--text-secondary)]", children: "This is the browser's storage allowance for this site, not free space on your device. Data lives in this browser only; clearing site data erases imported databases and progress." })
            ] }),
            e.jsxs("div", { className: "flex flex-wrap gap-2 mb-3", children: [
                e.jsx("button", { onClick: refresh, className: "px-3 py-1.5 text-xs rounded-lg border border-[var(--border-color)] text-[var(--text-primary)] hover:bg-[var(--bg-tertiary)]", children: "Refresh" }),
                e.jsx("button", { onClick: checkUpdate, className: "px-3 py-1.5 text-xs rounded-lg border border-[var(--border-color)] text-[var(--text-primary)] hover:bg-[var(--bg-tertiary)]", children: "Check for web update" }),
                e.jsx("button", { onClick: install, className: "px-3 py-1.5 text-xs rounded-lg border border-[var(--border-color)] text-[var(--text-primary)] hover:bg-[var(--bg-tertiary)]", children: canInstall ? "Install app" : "How to install" })
            ] }),
            installMsg && e.jsx("p", { className: "text-xs mb-2", style: { color: "var(--text-secondary)" }, children: installMsg }),
            upd && e.jsx("p", { className: "text-xs mb-2", style: { color: "var(--accent-primary)" }, children: upd }),
            err && e.jsx("p", { className: "text-xs mb-2", style: { color: "var(--incorrect,#ef4444)" }, children: err }),
            res.length > 0 && e.jsxs("div", { className: "space-y-2", children: [
                e.jsx("div", { className: "text-xs font-semibold text-[var(--text-secondary)]", children: "Imported resources" }),
                ...res.map((x) => {
                    const id = String(x && (x.id || x.resourceId) || "");
                    const name = x && (x.display_name || x.name || x.displayName) || id;
                    const bytes = Number(sizes[id]) || Number(x && (x.size_bytes || x.size)) || 0;
                    return e.jsxs("div", { className: "flex items-center justify-between gap-2 p-2 rounded-lg border border-[var(--border-color)]", children: [
                        e.jsxs("span", { className: "text-xs text-[var(--text-primary)] truncate", children: [ name, " — ", formatBytes(bytes) ] }),
                        e.jsx("button", { onClick: () => remove(id, name), disabled: busy === id, className: "px-2 py-1 text-xs rounded-lg border border-[var(--border-color)] text-[var(--incorrect,#ef4444)] hover:bg-[var(--bg-tertiary)] disabled:opacity-50", children: busy === id ? "Deleting…" : "Delete" })
                    ] }, id);
                })
            ] })
        ]
    });
};
const AppUpdatesCard = () => {
    const [t, a] = r.useState(!1);
    return e.jsx(SettingsCard, {
        title: "App updates",
        description: "Check whether a newer version of MingMing is available.",
        icon: e.jsx("svg", {
            xmlns: "http://www.w3.org/2000/svg",
            width: "16",
            height: "16",
            viewBox: "0 0 24 24",
            fill: "none",
            stroke: "currentColor",
            strokeWidth: "2",
            strokeLinecap: "round",
            strokeLinejoin: "round",
            children: e.jsxs("g", {
                children: [ e.jsx("path", { d: "M21 12a9 9 0 1 1-9-9c2.52 0 4.93 1 6.74 2.74L21 8" }), e.jsx("path", { d: "M21 3v5h-5" }) ]
            })
        }),
        children: e.jsx("button", {
            onClick: async () => {
                if (!t) {
                    a(!0);
                    try {
                        if (typeof window.checkForUpdates === "function") await window.checkForUpdates(!0);
                    } finally {
                        a(!1);
                    }
                }
            },
            disabled: t,
            className: "px-4 py-2 bg-[var(--accent-primary)] text-white text-sm font-semibold rounded-lg hover:opacity-90 transition-all disabled:opacity-60 disabled:cursor-not-allowed flex items-center gap-2",
            children: t ? e.jsxs(e.Fragment, {
                children: [ e.jsx("span", {
                    className: "inline-block w-4 h-4 border-2 border-white/40 border-t-white rounded-full animate-spin"
                }), "Checking..." ]
            }) : e.jsx(e.Fragment, {
                children: "Check now"
            })
        })
    });
};

const ResetProgressCard = ({onResetProgress: t, isResetting: a = !1}) => {
    const [s, i] = r.useState(!1), [n, l] = r.useState(""), [c, d] = r.useState(""), m = () => {
        a || (i(!1), l(""), d(""));
    };
    const resetDialogRef = r.useRef(null);
    useDialogA11y(s, m, resetDialogRef);
    return e.jsxs(e.Fragment, {
        children: [ e.jsxs(SettingsCard, {
            title: "Reset progress",
            description: "Permanently deletes your stats, progress, session history and app preferences.",
            tone: "danger",
            icon: e.jsx(w, {
                className: "w-4 h-4"
            }),
            children: [ e.jsxs("div", {
                className: "flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4",
                children: [ e.jsx("p", {
                    className: "text-sm font-medium text-[var(--text-primary)]",
                    children: "This cannot be undone."
                }), e.jsx("button", {
                    onClick: () => {
                        i(!0), l(""), d("");
                    },
                    disabled: a,
                    className: "flex items-center justify-center gap-2 bg-red-600/20 text-red-400 font-semibold py-2 px-6 rounded-lg border border-red-500/50 hover:bg-red-600/40 hover:text-red-300 transition-colors whitespace-nowrap w-full sm:w-auto disabled:opacity-50 disabled:cursor-not-allowed",
                    children: a ? e.jsxs(e.Fragment, {
                        children: [ e.jsx(f, {
                            className: "w-4 h-4 animate-spin"
                        }), "Resetting..." ]
                    }) : e.jsxs(e.Fragment, {
                        children: [ e.jsx(w, {
                            className: "w-5 h-5"
                        }), "Reset Progress" ]
                    })
                }) ]
            }) ]
        }), s && "undefined" != typeof document && h.createPortal(e.jsx("div", {
            className: `fixed inset-0 z-[${Z_LAYER.importModal}] flex items-center justify-center p-4 bg-transparent backdrop-blur-sm`,
            onClick: e => {
                e.target === e.currentTarget && m();
            },
            children: e.jsxs("div", {
                ref: resetDialogRef,
                tabIndex: -1,
                className: "bg-[var(--bg-secondary)] border border-red-500/20 rounded-2xl p-6 max-w-md w-full shadow-lift animate-modal-in",
                children: [ e.jsxs("div", {
                    className: "flex items-center gap-3 mb-4",
                    children: [ e.jsx("div", {
                        className: "w-10 h-10 rounded-full bg-red-500/20 flex items-center justify-center",
                        children: e.jsx(N, {
                            className: "w-5 h-5 text-red-500"
                        })
                    }), e.jsx("h3", {
                        className: "text-xl font-bold text-[var(--text-primary)]",
                        children: "Confirm Reset"
                    }), e.jsx("button", {
                        onClick: m,
                        disabled: a,
                        className: "ml-auto w-8 h-8 rounded-full bg-[var(--bg-tertiary)] hover:bg-[var(--bg-primary)] text-[var(--text-secondary)] transition-colors flex items-center justify-center disabled:opacity-50",
                        children: e.jsx(o, {
                            className: "w-4 h-4"
                        })
                    }) ]
                }), e.jsxs("div", {
                    className: "space-y-4",
                    children: [ e.jsxs("div", {
                        className: "p-4 bg-red-500/10 border border-red-500/20 rounded-lg",
                        children: [ e.jsx("p", {
                            className: "text-[var(--text-primary)] text-sm",
                            children: "This will permanently delete:"
                        }), e.jsxs("ul", {
                            className: "mt-2 text-sm text-[var(--text-secondary)] list-disc list-inside space-y-1",
                            children: [ e.jsx("li", {
                                children: "All your stats and progress"
                            }), e.jsx("li", {
                                children: "All themes"
                            }), e.jsx("li", {
                                children: "Session history"
                            }) ]
                        }) ]
                    }), e.jsxs("div", {
                        children: [ e.jsxs("label", {
                            className: "block text-sm font-medium text-[var(--text-primary)] mb-2",
                            children: [ "Type ", e.jsx("span", {
                                className: "font-bold text-red-400",
                                children: "RESET"
                            }), " to confirm:" ]
                        }), e.jsx("input", {
                            type: "text",
                            value: n,
                            onChange: e => {
                                l(e.target.value), d("");
                            },
                            disabled: a,
                            placeholder: "Type RESET",
                            className: "w-full px-4 py-3 bg-[var(--bg-primary)] border border-[var(--border-color)] rounded-lg text-[var(--text-primary)] focus:outline-none focus:ring-2 focus:ring-red-500/50 focus:border-red-500/50 disabled:opacity-50 uppercase",
                            autoFocus: !0
                        }), c && e.jsx("p", {
                            className: "mt-2 text-sm text-red-400",
                            children: c
                        }) ]
                    }), e.jsxs("div", {
                        className: "flex gap-3 pt-2",
                        children: [ e.jsx("button", {
                            onClick: m,
                            disabled: a,
                            className: "flex-1 py-3 px-4 rounded-lg bg-[var(--bg-tertiary)] text-[var(--text-primary)] font-medium hover:bg-[var(--bg-primary)] transition-colors disabled:opacity-50",
                            children: "Cancel"
                        }), e.jsx("button", {
                            onClick: async () => {
                                if ("RESET" === n) try {
                                    await t(), i(!1), l("");
                                } catch (e) {
                                    d("Failed to reset progress. Please try again.");
                                } else d("Please type RESET to confirm");
                            },
                            disabled: a || "RESET" !== n,
                            className: "flex-1 py-3 px-4 rounded-lg bg-red-600 text-white font-medium hover:bg-red-700 transition-colors disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center gap-2",
                            children: a ? e.jsxs(e.Fragment, {
                                children: [ e.jsx(f, {
                                    className: "w-4 h-4 animate-spin"
                                }), "Resetting..." ]
                            }) : "Reset Everything"
                        }) ]
                    }) ]
                }) ]
            })
        }), document.body) ]
    });
}, ThemeSection = ({currentTheme: t, setTheme: a}) => {
    return e.jsx(SettingsCard, {
        title: "Appearance",
        description: "The colour theme used across the whole app.",
        icon: e.jsx("svg", {
            xmlns: "http://www.w3.org/2000/svg",
            width: "16",
            height: "16",
            viewBox: "0 0 24 24",
            fill: "none",
            stroke: "currentColor",
            strokeWidth: "2",
            strokeLinecap: "round",
            strokeLinejoin: "round",
            children: e.jsxs("g", {
                children: [ e.jsx("circle", { cx: "13.5", cy: "6.5", r: "0.5", fill: "currentColor" }), e.jsx("circle", { cx: "17.5", cy: "10.5", r: "0.5", fill: "currentColor" }), e.jsx("circle", { cx: "8.5", cy: "7.5", r: "0.5", fill: "currentColor" }), e.jsx("circle", { cx: "6.5", cy: "12.5", r: "0.5", fill: "currentColor" }), e.jsx("path", { d: "M12 2C6.5 2 2 6.5 2 12s4.5 10 10 10c.926 0 1.648-.746 1.648-1.688 0-.437-.18-.835-.437-1.125-.29-.289-.438-.652-.438-1.125a1.64 1.64 0 0 1 1.668-1.668h1.996c3.051 0 5.555-2.503 5.555-5.554C21.965 6.012 17.461 2 12 2z" }) ]
            })
        }),
        children: e.jsx("div", {
            className: "mm-theme-groups",
            children: APP_THEME_FAMILIES.map(family => e.jsxs("div", {
                className: "mm-theme-group",
                children: [ e.jsx("div", {
                    className: "mm-theme-group-label",
                    children: family
                }), e.jsx("div", {
                    className: "mm-theme-grid",
                    children: APP_THEMES.filter(theme => theme.family === family).map(theme => e.jsxs("button", {
                        type: "button",
                        onClick: () => a(theme.id),
                        "aria-pressed": t === theme.id,
                        "data-tilt": "true",
                        title: theme.description,
                        className: "mm-theme-card" + (t === theme.id ? " is-active" : ""),
                        children: [ e.jsx("span", {
                            className: "mm-theme-swatch",
                            "aria-hidden": "true",
                            children: theme.swatch.map((color, index) => e.jsx("span", {
                                style: {
                                    background: color
                                }
                            }, index))
                        }), e.jsxs("span", {
                            className: "mm-theme-meta",
                            children: [ e.jsx("span", {
                                className: "mm-theme-name",
                                children: theme.label
                            }), e.jsx("span", {
                                className: "mm-theme-badge",
                                children: theme.isDark ? "Dark" : "Light"
                            }) ]
                        }) ]
                    }, theme.id))
                }) ]
            }, family))
        })
    });
}, BackupCard = () => {
    const [a, s] = r.useState(!1), [i, n] = r.useState(!1), [o, l] = r.useState(null), [c, d] = r.useState(() => "false" !== X.getItem(ae.BACKUP_REMINDER_ENABLED)), m = r.useRef(null);
    return e.jsxs(SettingsCard, {
        title: "Backup & restore",
        description: "Export your progress, highlights, notes and settings to one file, or restore them on this or another device.",
        icon: e.jsx(k, {
            className: "w-4 h-4"
        }),
        children: [ e.jsxs("div", {
            className: "flex flex-col sm:flex-row gap-3",
            children: [ e.jsx("button", {
                onClick: async () => {
                    s(!0), l(null);
                    try {
                        await ve.downloadExport(), l({
                            success: !0,
                            message: "Data exported successfully! Check your Downloads folder.",
                            imported: []
                        });
                    } catch (e) {
                        l({
                            success: !1,
                            message: "Failed to export data. Please try again.",
                            imported: []
                        });
                    } finally {
                        s(!1);
                    }
                },
                disabled: a,
                className: "flex-1 flex items-center justify-center gap-2 px-4 py-3 rounded-xl font-medium transition-all duration-200 bg-[var(--accent-primary)] text-white hover:bg-[var(--accent-primary-hover)] hover:-translate-y-[1px] hover:shadow-soft-lg active:translate-y-0 disabled:opacity-50 disabled:cursor-not-allowed",
                children: a ? e.jsxs(e.Fragment, {
                    children: [ e.jsx("div", {
                        className: "w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin"
                    }), "Exporting..." ]
                }) : e.jsxs(e.Fragment, {
                    children: [ e.jsx(FileUpIcon, {
                        className: "w-4 h-4"
                    }), "Export Data" ]
                })
            }), e.jsx("button", {
                onClick: () => {
                    l(null), m.current?.click();
                },
                disabled: i,
                className: "flex-1 flex items-center justify-center gap-2 px-4 py-3 rounded-xl font-medium transition-all duration-200 border-2 border-[var(--accent-primary)] text-[var(--accent-primary)] hover:bg-[var(--accent-primary)] hover:text-white hover:-translate-y-[1px] active:translate-y-0 disabled:opacity-50 disabled:cursor-not-allowed",
                children: i ? e.jsxs(e.Fragment, {
                    children: [ e.jsx("div", {
                        className: "w-4 h-4 border-2 border-current border-t-transparent rounded-full animate-spin"
                    }), "Importing..." ]
                }) : e.jsxs(e.Fragment, {
                    children: [ e.jsx(FileDownIcon, {
                        className: "w-4 h-4"
                    }), "Import Data" ]
                })
            }), e.jsx("input", {
                ref: m,
                type: "file",
                accept: ".json",
                onChange: async e => {
                    const t = e.target.files?.[0];
                    if (t) {
                        n(!0), l(null);
                        try {
                            const e = await ve.importData(t);
                            l(e), e.success && e.imported.length > 0 && setTimeout(() => window.location.reload(), 1500);
                        } catch (a) {
                            l({
                                success: !1,
                                message: "Failed to import data. Please check the file format.",
                                imported: []
                            });
                        } finally {
                            n(!1), m.current && (m.current.value = "");
                        }
                    }
                },
                className: "hidden"
            }) ]
        }), e.jsxs("div", {
            className: "mt-4 flex items-start gap-2 text-sm text-[var(--text-secondary)]",
            children: [ e.jsx(N, {
                className: "w-4 h-4 flex-shrink-0 mt-0.5 text-yellow-500"
            }), e.jsx("p", {
                children: 'Importing will merge with existing data. For a clean restore, clear your data first using the "Reset Progress" option below.'
            }) ]
        }), e.jsx("div", {
            className: "mt-4 pt-4 border-t border-[var(--border-color)]",
            children: e.jsxs("div", {
                className: "flex items-center justify-between gap-3",
                children: [ e.jsxs("div", {
                    className: "flex items-start gap-2 min-w-0",
                    children: [ e.jsx(S, {
                        className: "w-4 h-4 flex-shrink-0 mt-0.5 text-[var(--accent-primary)]"
                    }), e.jsxs("div", {
                        className: "min-w-0",
                        children: [ e.jsx("p", {
                            className: "text-sm font-medium text-[var(--text-primary)]",
                            children: "Weekly Backup Reminder"
                        }), e.jsx("p", {
                            className: "text-xs text-[var(--text-secondary)] mt-0.5",
                            children: "Get a weekly reminder to export your progress"
                        }) ]
                    }) ]
                }), e.jsx("button", {
                    type: "button",
                    role: "switch",
                    "aria-checked": c,
                    onClick: () => {
                        const e = !c;
                        d(e), X.setItem(ae.BACKUP_REMINDER_ENABLED, String(e)) || ne.error("Failed to save the backup reminder setting", {
                            enabled: e
                        }, "UserSettings"), e && (X.setItem(ae.BACKUP_REMINDER_LAST_SHOWN, (new Date).toISOString()) || ne.error("Failed to save the backup reminder timestamp", void 0, "UserSettings"));
                    },
                    className: "relative inline-flex h-6 w-11 flex-shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-none " + (c ? "bg-[var(--accent-primary)]" : "bg-gray-400/40"),
                    children: e.jsx("span", {
                        className: "pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow ring-0 transition duration-200 ease-in-out " + (c ? "translate-x-5" : "translate-x-0")
                    })
                }) ]
            })
        }), o && e.jsxs("div", {
            className: "mt-4 p-3 rounded-lg flex items-start gap-2 " + (o.success ? "bg-green-500/10 text-green-500 border border-green-500/30" : "bg-red-500/10 text-red-400 border border-red-500/30"),
            children: [ o.success ? e.jsx(E, {
                className: "w-5 h-5 flex-shrink-0 mt-0.5"
            }) : e.jsx(N, {
                className: "w-5 h-5 flex-shrink-0 mt-0.5"
            }), e.jsxs("div", {
                children: [ e.jsx("p", {
                    className: "font-medium",
                    children: o.message
                }), o.imported.length > 0 && e.jsxs("p", {
                    className: "text-sm mt-1 opacity-80",
                    children: [ "Imported: ", o.imported.join(", ") ]
                }) ]
            }) ]
        }) ]
    });
}, nt = ({icon: t, title: a, children: s}) => e.jsxs("div", {
    className: "border border-[var(--border-color)]/50 rounded-2xl p-5 bg-[var(--bg-secondary)]",
    children: [ e.jsxs("h2", {
        className: "text-base font-semibold text-[var(--text-primary)] flex items-center gap-2 mb-3",
        children: [ t, a ]
    }), e.jsx("div", {
        className: "text-sm text-[var(--text-secondary)] space-y-2 leading-relaxed",
        children: s
    }) ]
}), ot = ({number: t, text: a}) => e.jsxs("div", {
    className: "flex items-start gap-3",
    children: [ e.jsx("span", {
        className: "flex-shrink-0 w-6 h-6 rounded-full bg-[var(--accent-primary)]/15 text-[var(--accent-primary)] text-xs font-bold flex items-center justify-center mt-0.5",
        children: t
    }), e.jsx("p", {
        children: a
    }) ]
}), lt = ({icon: t, text: a, sub: s}) => e.jsxs("div", {
    className: "flex items-start gap-2",
    children: [ e.jsx("span", {
        className: "flex-shrink-0 mt-0.5 text-[var(--accent-primary)]",
        children: t ?? e.jsx(B, {
            className: "w-4 h-4"
        })
    }), e.jsxs("div", {
        children: [ e.jsx("span", {
            className: "text-[var(--text-primary)] font-medium",
            children: a
        }), s && e.jsx("p", {
            className: "text-[var(--text-secondary)] text-xs mt-0.5",
            children: s
        }) ]
    }) ]
});

// Reference library per question-bank publisher.
//
// The session Library button opens the current topic in a reference library.
// Which library belongs to a bank is a user preference (a user may own several
// libraries, or none), stored by `qbank-library-map.js`. Rows are the
// publishers of the installed banks; banks without a manifest publisher group
// under their own name so every bank stays mappable.
const ReferenceLibrarySettings = ({bare}) => {
    const [resources, setResources] = r.useState(null), [mapVersion, bumpMapVersion] = r.useState(0);
    r.useEffect(() => {
        let alive = !0;
        (async () => {
            try {
                const list = await unifiedResourceManager.getCatalog();
                alive && setResources(Array.isArray(list) ? list : []);
            } catch (error) {
                ne.warn("Could not list resources for the reference-library mapping", { error }, "Preferences");
                alive && setResources([]);
            }
        })();
        return () => {
            alive = !1;
        };
    }, []);
    const banks = r.useMemo(() => listQbankIdentities(resources || []), [resources]), libraries = r.useMemo(() => listReaderLibraries(resources || []), [resources]), libraryMap = r.useMemo(() => readLibraryMap(), [mapVersion, resources]);
    const chooseLibrary = (label, libraryId) => {
        const ok = libraryId ? setLibraryLink(label, libraryId) : clearLibraryLink(label);
        ok || ne.warn("Could not save the reference-library link", { label, libraryId }, "Preferences"), bumpMapVersion(v => v + 1);
    };
    return e.jsx(SettingsCard, {
        bare,
        title: "Question bank libraries",
        description: "Which library the session Library button opens for each bank.",
        modalTitle: "Question bank libraries",
        modalSummary: null === resources ? "Reading resources…" : banks.length + " banks · " + libraries.length + " libraries",
        badge: null === resources ? null : banks.length + " banks",
        icon: e.jsx("svg", {
            xmlns: "http://www.w3.org/2000/svg",
            width: "16",
            height: "16",
            viewBox: "0 0 24 24",
            fill: "none",
            stroke: "currentColor",
            strokeWidth: "2",
            strokeLinecap: "round",
            strokeLinejoin: "round",
            children: e.jsxs("g", {
                children: [ e.jsx("path", { d: "M4 19.5A2.5 2.5 0 0 1 6.5 17H20" }), e.jsx("path", { d: "M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z" }) ]
            })
        }),
        children: null === resources ? e.jsx("p", {
            className: "text-sm text-[var(--text-secondary)]",
            children: "Reading installed resources…"
        }) : 0 === banks.length ? e.jsx("p", {
            className: "text-sm text-[var(--text-secondary)]",
            children: "No question banks imported yet."
        }) : 0 === libraries.length ? e.jsx("p", {
            className: "text-sm text-[var(--text-secondary)]",
            children: "No reference library imported yet. Import one in Libraries first."
        }) : e.jsx("div", {
            className: "space-y-2",
            children: banks.map(bank => {
                const mapped = libraryMap[bank.key]?.libraryId || "", suggested = suggestLibraryFor(bank.key, libraries);
                return e.jsxs("div", {
                    className: "flex flex-col sm:flex-row sm:items-center gap-2 p-3 rounded-xl bg-[var(--bg-primary)] border border-[var(--border-color)]/60",
                    children: [ e.jsxs("div", {
                        className: "min-w-0 flex-1",
                        children: [ e.jsx("p", {
                            className: "text-sm font-medium text-[var(--text-primary)] truncate",
                            children: bank.label
                        }), e.jsx("p", {
                            className: "text-xs text-[var(--text-secondary)] truncate mt-0.5",
                            children: bank.declared ? bank.bankNames.length + " question bank" + (1 === bank.bankNames.length ? "" : "s") : "No publisher declared — grouped by bank name"
                        }), !mapped && suggested && e.jsxs("p", {
                            className: "text-xs text-[var(--text-secondary)] truncate mt-0.5",
                            children: [ "Suggested: ", suggested.name ]
                        }) ]
                    }), e.jsxs("div", {
                        className: "flex items-center gap-2 shrink-0",
                        children: [ e.jsxs("select", {
                            value: mapped,
                            onChange: event => chooseLibrary(bank.label, event.target.value),
                            className: "mm-themed-select rounded-lg px-2 py-1.5 text-xs max-w-[220px]",
                            children: [ e.jsx("option", {
                                value: "",
                                children: suggested ? "Automatic (" + suggested.name + ")" : "Not linked"
                            }), libraries.map(library => e.jsx("option", {
                                value: library.id,
                                children: library.name
                            }, library.id)) ]
                        }), mapped && e.jsx("button", {
                            onClick: () => chooseLibrary(bank.label, ""),
                            className: "text-xs text-[var(--text-secondary)] hover:text-[var(--text-primary)] px-1.5 py-1 rounded-md hover:bg-[var(--bg-secondary)]",
                            children: "Clear"
                        }) ]
                    }) ]
                }, bank.key);
            })
        })
    });
};

// Default session screen (skin) per question-bank publisher.
// Unchosen defaults to MingMing for every publisher — the old publisher
// hardcoding (AMBOSS→amboss, UWorld/NBME→nbme) is gone; the user picks.
const DefaultSessionScreenSettings = ({bare}) => {
    const [resources, setResources] = r.useState(null), [mapVersion, bumpMapVersion] = r.useState(0);
    r.useEffect(() => {
        let alive = !0;
        (async () => {
            try {
                const list = await unifiedResourceManager.getCatalog();
                alive && setResources(Array.isArray(list) ? list : []);
            } catch (error) {
                ne.warn("Could not list resources for the session-screen mapping", { error }, "Preferences");
                alive && setResources([]);
            }
        })();
        return () => {
            alive = !1;
        };
    }, []);
    const banks = r.useMemo(() => listQbankIdentities(resources || []), [resources]), appearanceMap = r.useMemo(() => readAppearanceMap(), [mapVersion, resources]);
    const chooseAppearance = (label, appearance) => {
        const ok = appearance && appearance !== DEFAULT_APPEARANCE ? setAppearanceLink(label, appearance) : clearAppearanceLink(label);
        ok || ne.warn("Could not save the session-screen choice", { label, appearance }, "Preferences"), bumpMapVersion(v => v + 1);
    };
    return e.jsx(SettingsCard, {
        bare,
        title: "Default session screen",
        description: "Session skin for each bank. Defaults to MingMing.",
        modalTitle: "Default session screen",
        modalSummary: null === resources ? "Reading resources…" : banks.length + " banks",
        badge: null === resources ? null : banks.length + " banks",
        icon: e.jsx("svg", {
            xmlns: "http://www.w3.org/2000/svg",
            width: "16",
            height: "16",
            viewBox: "0 0 24 24",
            fill: "none",
            stroke: "currentColor",
            strokeWidth: "2",
            strokeLinecap: "round",
            strokeLinejoin: "round",
            children: e.jsxs("g", {
                children: [ e.jsx("rect", { x: "3", y: "3", width: "18", height: "18", rx: "2" }), e.jsx("path", { d: "M3 9h18" }), e.jsx("path", { d: "M9 21V9" }) ]
            })
        }),
        children: null === resources ? e.jsx("p", {
            className: "text-sm text-[var(--text-secondary)]",
            children: "Reading installed resources…"
        }) : 0 === banks.length ? e.jsx("p", {
            className: "text-sm text-[var(--text-secondary)]",
            children: "No question banks imported yet."
        }) : e.jsx("div", {
            className: "space-y-2",
            children: banks.map(bank => {
                const chosen = appearanceMap[bank.key]?.appearance || "";
                return e.jsxs("div", {
                    className: "flex flex-col sm:flex-row sm:items-center gap-2 p-3 rounded-xl bg-[var(--bg-primary)] border border-[var(--border-color)]/60",
                    children: [ e.jsxs("div", {
                        className: "min-w-0 flex-1",
                        children: [ e.jsx("p", {
                            className: "text-sm font-medium text-[var(--text-primary)] truncate",
                            children: bank.label
                        }), e.jsx("p", {
                            className: "text-xs text-[var(--text-secondary)] truncate mt-0.5",
                            children: bank.declared ? bank.bankNames.length + " question bank" + (1 === bank.bankNames.length ? "" : "s") : "No publisher declared — grouped by bank name"
                        }) ]
                    }), e.jsxs("div", {
                        className: "flex items-center gap-2 shrink-0",
                        children: [ e.jsxs("select", {
                            value: chosen || DEFAULT_APPEARANCE,
                            onChange: event => chooseAppearance(bank.label, event.target.value),
                            className: "mm-themed-select rounded-lg px-2 py-1.5 text-xs max-w-[220px]",
                            children: [ e.jsx("option", {
                                value: DEFAULT_APPEARANCE,
                                children: "MingMing (default)"
                            }), APPEARANCE_OPTIONS.filter(option => option.value !== DEFAULT_APPEARANCE).map(option => e.jsx("option", {
                                value: option.value,
                                children: option.label
                            }, option.value)) ]
                        }), chosen && chosen !== DEFAULT_APPEARANCE && e.jsx("button", {
                            onClick: () => chooseAppearance(bank.label, DEFAULT_APPEARANCE),
                            className: "text-xs text-[var(--text-secondary)] hover:text-[var(--text-primary)] px-1.5 py-1 rounded-md hover:bg-[var(--bg-secondary)]",
                            children: "Clear"
                        }) ]
                    }) ]
                }, bank.key);
            })
        })
    });
};

// Upper bound for questions in one qbank session (replaces the fixed 100 cap).
const SessionQuestionLimitSettings = () => {
    const [value, setValue] = r.useState(() => String(getQbankSessionMaxQuestions())), [saved, setSaved] = r.useState(!1);
    const commit = raw => {
        const n = setQbankSessionMaxQuestions(raw);
        if (null != n) {
            setValue(String(n)), setSaved(!0), setTimeout(() => setSaved(!1), 1500);
        } else {
            setValue(String(getQbankSessionMaxQuestions()));
        }
    };
    return e.jsx(SettingsCard, {
        title: "Max questions per session",
        description: "Session question cap (default " + DEFAULT_QBANK_SESSION_MAX_QUESTIONS + ").",
        icon: e.jsx("svg", {
            xmlns: "http://www.w3.org/2000/svg",
            width: "16",
            height: "16",
            viewBox: "0 0 24 24",
            fill: "none",
            stroke: "currentColor",
            strokeWidth: "2",
            strokeLinecap: "round",
            strokeLinejoin: "round",
            children: e.jsxs("g", {
                children: [ e.jsx("path", { d: "M8 6h13" }), e.jsx("path", { d: "M8 12h13" }), e.jsx("path", { d: "M8 18h13" }), e.jsx("path", { d: "M3 6h.01" }), e.jsx("path", { d: "M3 12h.01" }), e.jsx("path", { d: "M3 18h.01" }) ]
            })
        }),
        children: e.jsxs("div", {
            className: "flex flex-col sm:flex-row sm:items-center gap-3",
            children: [ e.jsxs("label", {
                className: "flex items-center gap-2 text-sm text-[var(--text-primary)]",
                children: [ e.jsx("span", {
                    className: "text-[var(--text-secondary)]",
                    children: "Limit"
                }), e.jsx("input", {
                    type: "number",
                    min: "1",
                    max: String(QBANK_SESSION_MAX_QUESTIONS_LIMIT),
                    value: value,
                    onChange: event => {
                        setValue(event.target.value), setSaved(!1);
                    },
                    onBlur: () => commit(value),
                    onKeyDown: event => {
                        "Enter" === event.key && (event.currentTarget.blur(), commit(value));
                    },
                    className: "mm-themed-select w-28 rounded-lg px-2 py-1.5 text-sm"
                }) ]
            }), e.jsxs("p", {
                className: "text-xs text-[var(--text-secondary)]",
                children: [ "1–", QBANK_SESSION_MAX_QUESTIONS_LIMIT, " questions", saved ? " · Saved" : "" ]
            }) ]
        })
    });
};

// Universal default: highlight the whole word when the user highlights part
// of a word. Applies across the article reader and quiz screens.
const TopicFilterSettings = () => {
    const [on, setOn] = r.useState(readTopicFilterEnabled);
    return e.jsx(SettingsCard, {
        title: "Topic filter",
        description: "Show the Topic selector when building a session. When off, session questions are not filtered by topic.",
        icon: e.jsx("svg", {
            xmlns: "http://www.w3.org/2000/svg",
            width: "16",
            height: "16",
            viewBox: "0 0 24 24",
            fill: "none",
            stroke: "currentColor",
            strokeWidth: "2",
            strokeLinecap: "round",
            strokeLinejoin: "round",
            children: e.jsxs("g", {
                children: [ e.jsx("path", { d: "M3 5h18" }), e.jsx("path", { d: "M6 12h12" }), e.jsx("path", { d: "M10 19h4" }) ]
            })
        }),
        children: e.jsxs("div", {
            className: "flex items-center justify-between",
            children: [ e.jsxs("div", {
                className: "flex items-center gap-3",
                children: [ e.jsx("div", {
                    className: "text-sm text-[var(--text-primary)] font-medium",
                    children: "Enabled"
                }), e.jsx("div", {
                    className: "text-xs text-[var(--text-secondary)]",
                    children: on ? "On" : "Off"
                }) ]
            }), e.jsx("div", {
                className: "shrink-0 ml-4",
                children: e.jsx(Ce, {
                    checked: on,
                    onCheckedChange: v => {
                        setOn(v), writeTopicFilterEnabled(v);
                    }
                })
            }) ]
        })
    });
};

const HighlightColorPickerModal = ({colors, onChange, onClose}) => {
    const [custom, setCustom] = r.useState("#4db6ac");
    const [note, setNote] = r.useState("");
    const toggle = hex => {
        const exists = colors.some(c => c.toLowerCase() === hex.toLowerCase());
        if (exists) {
            setNote("");
            return onChange(colors.filter(c => c.toLowerCase() !== hex.toLowerCase()));
        }
        if (colors.length >= MAX_TOOLBAR_HIGHLIGHT_COLORS) return setNote(`Up to ${MAX_TOOLBAR_HIGHLIGHT_COLORS} colours. Uncheck one first.`);
        setNote("");
        onChange([...colors, hex]);
    };
    const addCustom = () => {
        const hex = String(custom || "").trim();
        if (!isHexColor(hex)) return setNote("Enter a hex colour like #4db6ac.");
        if (colors.some(c => c.toLowerCase() === hex.toLowerCase())) return setNote("That colour is already selected.");
        if (colors.length >= MAX_TOOLBAR_HIGHLIGHT_COLORS) return setNote(`Up to ${MAX_TOOLBAR_HIGHLIGHT_COLORS} colours. Uncheck one first.`);
        setNote("");
        onChange([...colors, hex]);
    };
    const rows = HIGHLIGHT_COLORS.concat(
        colors
            .filter(hex => !HIGHLIGHT_COLORS.some(p => p.color.toLowerCase() === hex.toLowerCase()))
            .map(hex => ({ id: `custom-${hex}`, color: hex, name: "Custom" }))
    );
    const modal = e.jsx("div", {
        className: "mm-hl-modal-overlay",
        onMouseDown: ev => { if (ev.target === ev.currentTarget) onClose(); },
        children: e.jsxs("div", {
            className: "mm-hl-modal",
            role: "dialog",
            "aria-modal": "true",
            "aria-label": "Highlight Colors",
            children: [ e.jsxs("div", {
                className: "mm-hl-modal-head",
                children: [ e.jsxs("div", {
                    children: [ e.jsx("h3", { children: "Highlight Colors" }), e.jsxs("p", {
                        children: [ colors.length, " of ", MAX_TOOLBAR_HIGHLIGHT_COLORS, " shown in the toolbar." ]
                    }) ]
                }), e.jsx("button", {
                    type: "button",
                    className: "mm-icon-btn",
                    onClick: onClose,
                    "aria-label": "Close",
                    children: e.jsx(o, { size: 16 })
                }) ]
            }), e.jsx("div", {
                className: "mm-hl-modal-chosen",
                children: colors.length === 0
                    ? e.jsx("span", { className: "mm-hl-modal-muted", children: "Pick at least one colour." })
                    : colors.map((hex, idx) => e.jsxs("span", {
                        className: "mm-hl-chip",
                        style: { backgroundColor: hex },
                        children: [ e.jsx("span", { children: String(idx + 1) }), e.jsx("button", {
                            type: "button",
                            onClick: () => toggle(hex),
                            "aria-label": "Remove",
                            children: "×"
                        }) ]
                    }, hex + idx))
            }), e.jsx("div", {
                className: "mm-hl-modal-list",
                children: rows.map(({id, color, name}) => {
                    const selected = colors.some(c => c.toLowerCase() === color.toLowerCase());
                    const order = colors.findIndex(c => c.toLowerCase() === color.toLowerCase());
                    const full = colors.length >= MAX_TOOLBAR_HIGHLIGHT_COLORS && !selected;
                    return e.jsxs("button", {
                        type: "button",
                        className: "mm-hl-modal-row" + (selected ? " is-selected" : "") + (full ? " is-full" : ""),
                        onClick: () => toggle(color),
                        "aria-pressed": selected,
                        children: [ e.jsx("span", {
                            className: "mm-hl-row-check",
                            children: selected ? "✓" : ""
                        }), e.jsx("span", {
                            className: "mm-hl-row-swatch",
                            style: { backgroundColor: color }
                        }), e.jsxs("span", {
                            className: "mm-hl-row-text",
                            children: [ e.jsx("span", { className: "mm-hl-row-name", children: name }), e.jsx("span", { className: "mm-hl-row-hex", children: color }) ]
                        }), selected && e.jsx("span", { className: "mm-hl-row-order", children: order + 1 }) ]
                    }, id);
                })
            }), note && e.jsx("div", { className: "mm-hl-picker-note", children: note }), e.jsxs("div", {
                className: "mm-hl-modal-custom",
                children: [ e.jsx("input", {
                    type: "color",
                    className: "mm-hl-color-input",
                    value: /^#[0-9a-f]{6}$/i.test(custom) ? custom : "#4db6ac",
                    onChange: ev => setCustom(ev.target.value),
                    "aria-label": "Custom colour"
                }), e.jsx("input", {
                    type: "text",
                    className: "mm-hl-hex-input",
                    value: custom,
                    placeholder: "#rrggbb",
                    onChange: ev => setCustom(ev.target.value),
                    onKeyDown: ev => { if (ev.key === "Enter") { ev.preventDefault(); addCustom(); } }
                }), e.jsx("button", {
                    type: "button",
                    className: "mm-btn mm-btn--primary",
                    onClick: addCustom,
                    children: "Add colour"
                }) ]
            }), e.jsxs("div", {
                className: "mm-hl-modal-foot",
                children: [ e.jsx("span", { className: "mm-hl-modal-muted", children: "The toolbar shows these in order." }), e.jsx("button", {
                    type: "button",
                    className: "mm-btn mm-btn--primary",
                    onClick: onClose,
                    children: "Done"
                }) ]
            }) ]
        })
    });
    return "undefined" !== typeof document ? h.createPortal(modal, document.body) : modal;
};

const HighlightSettingsCard = () => {
    const [on, setOn] = r.useState(readHighlightFullWords);
    const [layout, setLayout] = r.useState(readHighlightToolbarLayout);
    const [toolbarColors, setToolbarColors] = r.useState(readHighlightToolbarColors);
    const [customColor, setCustomColor] = r.useState("#7e57c2");
    const [colorNote, setColorNote] = r.useState("");
    const [pickerOpen, setPickerOpen] = r.useState(false);
    const commitColors = next => {
        setToolbarColors(next);
        writeHighlightToolbarColors(next);
    };
    const toggleColor = hex => {
        if (toolbarColors.includes(hex)) {
            setColorNote("");
            return commitColors(toolbarColors.filter(c => c !== hex));
        }
        if (toolbarColors.length >= MAX_TOOLBAR_HIGHLIGHT_COLORS) {
            setColorNote(`Up to ${MAX_TOOLBAR_HIGHLIGHT_COLORS} colours. Uncheck one first.`);
            return;
        }
        setColorNote("");
        commitColors([...toolbarColors, hex]);
    };
    const addCustomColor = () => {
        const hex = String(customColor || "").trim();
        if (!isHexColor(hex)) { setColorNote("Enter a hex colour like #4db6ac."); return; }
        if (toolbarColors.some(c => c.toLowerCase() === hex.toLowerCase())) { setColorNote("That colour is already selected."); return; }
        if (toolbarColors.length >= MAX_TOOLBAR_HIGHLIGHT_COLORS) { setColorNote(`Up to ${MAX_TOOLBAR_HIGHLIGHT_COLORS} colours. Uncheck one first.`); return; }
        setColorNote("");
        commitColors([...toolbarColors, hex]);
    };
    const layoutOptions = [ {
        value: HIGHLIGHT_TOOLBAR_LAYOUT.WRAP,
        label: "Wrap"
    }, {
        value: HIGHLIGHT_TOOLBAR_LAYOUT.SLIDE,
        label: "Slide"
    } ];
    return e.jsx(SettingsCard, {
        title: "Highlights",
        description: "Applies to readers and quizzes.",
        icon: e.jsx("svg", {
            xmlns: "http://www.w3.org/2000/svg",
            width: "16",
            height: "16",
            viewBox: "0 0 24 24",
            fill: "none",
            stroke: "currentColor",
            strokeWidth: "2",
            strokeLinecap: "round",
            strokeLinejoin: "round",
            children: e.jsxs("g", {
                children: [ e.jsx("path", { d: "M3 7h18" }), e.jsx("path", { d: "M5 12h14" }), e.jsx("path", { d: "M7 17h10" }) ]
            })
        }),
        children: e.jsxs("div", {
            className: "space-y-3",
            children: [ e.jsxs("div", {
                className: "flex items-center justify-between",
                children: [ e.jsxs("div", {
                    className: "flex items-center gap-3",
                    children: [ e.jsx("div", {
                        className: "text-sm text-[var(--text-primary)] font-medium",
                        children: "Highlight full words"
                    }), e.jsx("div", {
                        className: "text-xs text-[var(--text-secondary)]",
                        children: on ? "On" : "Off"
                    }) ]
                }), e.jsx("div", {
                    className: "shrink-0 ml-4",
                    children: e.jsx(Ce, {
                        checked: on,
                        onCheckedChange: v => {
                            setOn(v), writeHighlightFullWords(v);
                        }
                    })
                }) ]
            }), e.jsxs("div", {
                className: "flex items-center justify-between gap-3",
                children: [ e.jsxs("div", {
                    className: "min-w-0",
                    children: [ e.jsx("div", {
                        className: "text-sm text-[var(--text-primary)] font-medium",
                        children: "Toolbar layout"
                    }), e.jsx("div", {
                        className: "text-xs text-[var(--text-secondary)]",
                        children: layout === HIGHLIGHT_TOOLBAR_LAYOUT.WRAP ? "Wrap: every colour is shown" : "Slide: the colour row scrolls sideways"
                    }) ]
                }), e.jsx("div", {
                    className: "flex shrink-0 rounded-lg overflow-hidden",
                    style: {
                        border: "1px solid var(--border-color)"
                    },
                    children: layoutOptions.map(opt => e.jsx("button", {
                        onClick: () => {
                            setLayout(opt.value), writeHighlightToolbarLayout(opt.value);
                        },
                        className: "px-3 py-1.5 text-xs font-medium transition-colors",
                        style: {
                            backgroundColor: layout === opt.value ? "var(--accent-primary)" : "var(--bg-tertiary)",
                            color: layout === opt.value ? "#fff" : "var(--text-secondary)"
                        },
                        "aria-pressed": layout === opt.value,
                        children: opt.label
                    }, opt.value))
                }) ]
            }), e.jsxs("div", {
                className: "flex items-center justify-between gap-3",
                children: [ e.jsxs("div", {
                    className: "min-w-0",
                    children: [ e.jsx("div", {
                        className: "text-sm text-[var(--text-primary)] font-medium",
                        children: "Highlight Colors"
                    }), e.jsxs("div", {
                        className: "text-xs text-[var(--text-secondary)]",
                        children: [ toolbarColors.length, " of ", MAX_TOOLBAR_HIGHLIGHT_COLORS, " selected" ]
                    }) ]
                }), e.jsx("button", {
                    type: "button",
                    className: "mm-btn shrink-0",
                    onClick: () => setPickerOpen(true),
                    children: "Choose colours"
                }) ]
            }), pickerOpen && e.jsx(HighlightColorPickerModal, {
                colors: toolbarColors,
                onChange: next => {
                    setToolbarColors(next);
                    writeHighlightToolbarColors(next);
                },
                onClose: () => setPickerOpen(false)
            }) ]
        })
    });
};

// Keyboard cursor is a global reading preference: it follows the user between
// the article reader and every question bank, like "Highlight full words".
const ShortcutsDialog = ({open, onClose, sections = ALL_SHORTCUT_SECTIONS, title = "Keyboard shortcuts"}) => {
    const ref = r.useRef(null), cardRef = r.useRef(null);
    useDialogA11y(open, onClose, cardRef);
    if (!open) return null;
    return h.createPortal(e.jsx("div", {
        ref: ref,
        className: "mm-shortcuts-overlay",
        onClick: ev => { ev.target === ref.current && onClose(); },
        children: e.jsxs("div", {
            ref: cardRef,
            tabIndex: -1,
            className: "mm-shortcuts-card",
            children: [ e.jsxs("div", {
                className: "flex items-center justify-between px-5 py-4",
                style: { borderBottom: "1px solid var(--border-color)" },
                children: [ e.jsx("h3", {
                    className: "text-sm font-bold text-[var(--text-primary)]",
                    children: title
                }), e.jsx("button", {
                    onClick: onClose,
                    className: "p-1.5 rounded-lg text-[var(--text-secondary)] hover:text-[var(--text-primary)]",
                    "aria-label": "Close shortcuts",
                    children: e.jsx(o, { size: 18 })
                }) ]
            }), e.jsx("div", {
                className: "px-5 py-4 space-y-4",
                children: sections.map(section => e.jsxs("div", {
                    children: [ e.jsx("div", {
                        className: "text-[10px] font-bold uppercase tracking-wide text-[var(--text-secondary)] mb-2",
                        children: section.title
                    }), e.jsx("div", {
                        className: "space-y-2",
                        children: section.items.map(([key, action]) => e.jsxs("div", {
                            className: "flex items-center gap-3 text-xs",
                            children: [ e.jsx("span", {
                                className: "font-mono shrink-0 px-2 py-1 rounded-md",
                                style: { backgroundColor: "var(--bg-tertiary)", color: "var(--text-primary)", minWidth: "124px", textAlign: "center" },
                                children: key
                            }), e.jsx("span", {
                                className: "text-[var(--text-secondary)]",
                                children: action
                            }) ]
                        }, key))
                    }) ]
                }, section.title))
            }) ]
        })
    }), document.body);
};

const KeyboardCursorSettingsCard = () => {
    const [on, setOn] = r.useState(readKeyboardCaretEnabled);
    const [autoHighlight, setAutoHighlight] = r.useState(readSelectToHighlight);
    const [multicolor, setMulticolor] = r.useState(readMulticolorCaret);
    const row = (label, checked, write) => e.jsxs("div", {
        className: "flex items-center justify-between py-1.5",
        children: [ e.jsx("div", {
            className: "text-sm text-[var(--text-primary)] font-medium",
            children: label
        }), e.jsx("div", {
            className: "shrink-0 ml-4",
            children: e.jsx(Ce, {
                checked: checked,
                onCheckedChange: v => {
                    write(v);
                    window.dispatchEvent(new CustomEvent("mm-keyboard-caret-changed"));
                }
            })
        }) ]
    });
    return e.jsxs(SettingsCard, {
        title: "Keyboard cursor",
        description: "A read-only cursor for article and quiz content, driven entirely from the keyboard.",
        icon: e.jsx("svg", {
            xmlns: "http://www.w3.org/2000/svg",
            width: "16",
            height: "16",
            viewBox: "0 0 24 24",
            fill: "none",
            stroke: "currentColor",
            strokeWidth: "2",
            strokeLinecap: "round",
            strokeLinejoin: "round",
            children: e.jsxs("g", {
                children: [ e.jsx("path", { d: "M12 2v20" }), e.jsx("path", { d: "M8 6l4-4 4 4" }), e.jsx("path", { d: "M8 18l4 4 4-4" }) ]
            })
        }),
        children: [ row("Cursor", on, v => { setOn(v); writeKeyboardCaretEnabled(v); }), on && row("Select to highlight", autoHighlight, v => { setAutoHighlight(v); writeSelectToHighlight(v); }), on && row("Multicolor cursor", multicolor, v => { setMulticolor(v); writeMulticolorCaret(v); }) ]
    });
};

// App-wide shortcut reference. Shortcuts are not reading- or cursor-only, so
// this lives in its own section at the end of Settings.
const AppShortcutsCard = () => {
    const [open, setOpen] = r.useState(!1);
    return e.jsxs(SettingsCard, {
        title: "Keyboard shortcuts",
        description: "Shortcuts work everywhere: quiz sessions, readers, navigation and the keyboard cursor.",
        icon: e.jsx("svg", {
            viewBox: "0 0 24 24",
            fill: "none",
            stroke: "currentColor",
            strokeWidth: 2,
            strokeLinecap: "round",
            strokeLinejoin: "round",
            "aria-hidden": "true",
            children: e.jsxs(e.Fragment, {
                children: [ e.jsx("rect", { x: 2, y: 6, width: 20, height: 12, rx: 2 }), e.jsx("path", { d: "M6 10h.01M10 10h.01M14 10h.01M18 10h.01M8 14h8" }) ]
            })
        }),
        children: [ e.jsxs("div", {
            className: "flex flex-col sm:flex-row sm:items-center justify-between gap-3",
            children: [ e.jsx("span", {
                className: "text-xs text-[var(--text-secondary)]",
                children: "Quiz, reader, keyboard-cursor and navigation keys"
            }), e.jsx("button", {
                type: "button",
                onClick: () => setOpen(!0),
                className: "mm-btn shrink-0 self-start sm:self-auto",
                children: "View all shortcuts"
            }) ]
        }), e.jsx(ShortcutsDialog, { open: open, onClose: () => setOpen(!1) }) ]
    });
};

// Preferences is the home for universal defaults (not per-bank settings). The
// library/session defaults and the AI key live here; more default behaviours
// land here as single cards.
const ContentFontCard = ({bare}) => {
    const [fonts, setFonts] = r.useState(() => listContentFonts());
    const [activeId, setActiveId] = r.useState(() => currentContentFont()?.id || "");
    const [family, setFamily] = r.useState("");
    const [busy, setBusy] = r.useState("");
    const [err, setErr] = r.useState("");
    const [previews, setPreviews] = r.useState({});
    const fileRef = r.useRef(null);
    const refresh = () => { setFonts(listContentFonts()); setActiveId(currentContentFont()?.id || ""); };
    r.useEffect(() => {
        const onChange = () => refresh();
        window.addEventListener("mm-content-font-changed", onChange);
        return () => window.removeEventListener("mm-content-font-changed", onChange);
    }, []);
    r.useEffect(() => {
        let cancelled = !1;
        releaseFontPreviewFaces();
        setPreviews({});
        const active = fonts.find(f => f.id === activeId);
        if (!active) return () => { cancelled = !0; };
        previewFontFamily(active.id).then(family => {
            if (!cancelled && family) setPreviews({ [active.id]: family });
        }).catch(() => {});
        return () => { cancelled = !0; };
    }, [ fonts ]);
    const run = async (label, fn) => {
        setBusy(label); setErr("");
        try { await fn(); refresh(); }
        catch (e) { setErr(String(e && e.message || e)); }
        finally { setBusy(""); }
    };
    const onImport = (ev) => {
        const files = Array.from(ev.target.files || []);
        if (!files.length) return;
        run("import", async () => {
            await importContentFonts(files, family);
            setFamily("");
            if (fileRef.current) fileRef.current.value = "";
        });
    };
    return e.jsxs(SettingsCard, {
        bare,
        title: "Content fonts",
        description: "Bring your own fonts for article and quiz content. Select one to apply; none are bundled.",
        modalTitle: "Content fonts",
        modalSummary: fonts.length ? fonts.length + " font" + (1 === fonts.length ? "" : "s") + (activeId ? " · 1 active" : "") : "No fonts imported",
        icon: e.jsx("svg", { xmlns: "http://www.w3.org/2000/svg", width: "16", height: "16", viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: "2", strokeLinecap: "round", strokeLinejoin: "round", children: e.jsxs("g", { children: [ e.jsx("path", { d: "M4 7V4h16v3" }), e.jsx("path", { d: "M9 20h6" }), e.jsx("path", { d: "M12 4v16" }) ] }) }),
        children: [
            fonts.length > 0 && e.jsxs("div", { className: "space-y-2 mb-4", children: fonts.map(f => e.jsxs("div", {
                className: "p-3 rounded-lg border " + (f.id === activeId ? "border-[var(--accent-primary)]" : "border-[var(--border-color)]"),
                children: [
                    e.jsxs("div", { className: "flex items-center justify-between gap-2", children: [
                        e.jsxs("span", { className: "text-sm font-semibold text-[var(--text-primary)] truncate", children: [ f.family || f.id, f.id === activeId ? " — active" : "" ] }),
                        e.jsxs("div", { className: "flex gap-2", children: [
                            f.id !== activeId && e.jsx("button", { onClick: () => run("select-" + f.id, () => selectContentFont(f.id)), disabled: !!busy, className: "px-2 py-1 text-xs rounded-lg border border-[var(--border-color)] text-[var(--text-primary)] hover:bg-[var(--bg-tertiary)]", children: "Use" }),
                            e.jsx("button", { onClick: () => run("toggle-" + f.id, () => setContentFontEnabled(f.id, !f.enabled)), disabled: !!busy, className: "px-2 py-1 text-xs rounded-lg border border-[var(--border-color)] text-[var(--text-primary)] hover:bg-[var(--bg-tertiary)]", children: f.enabled ? "Disable" : "Enable" }),
                            e.jsx("button", { onClick: () => run("delete-" + f.id, () => deleteContentFont(f.id)), disabled: !!busy, className: "px-2 py-1 text-xs rounded-lg border border-[var(--border-color)] text-[var(--incorrect,#ef4444)] hover:bg-[var(--bg-tertiary)]", children: busy === "delete-" + f.id ? "Deleting…" : "Delete" })
                        ] })
                    ] }),
                    e.jsx("div", { className: "text-xs text-[var(--text-secondary)] mt-1", children: (f.files || []).map(x => x.role).join(" · ") }),
                    f.id === activeId && e.jsx("div", {
                        className: "mt-2 px-3 py-2 rounded-md border border-[var(--border-color)] bg-[var(--bg-primary)]",
                        style: previews[f.id] ? { fontFamily: `"${previews[f.id]}", Georgia, serif` } : undefined,
                        children: e.jsxs("div", { className: "flex flex-col gap-1", children: [
                            e.jsx("span", { className: "text-base break-words", children: "The quick brown fox jumps over the lazy dog 123" }),
                            e.jsx("span", { className: "text-xs text-[var(--text-secondary)]", children: `${f.family || f.id} — preview only; content uses the active font` })
                        ] })
                    })
                ]
            }, f.id)) }),
            e.jsxs("div", { className: "flex flex-wrap items-center gap-2", children: [
                e.jsx("input", { ref: fileRef, type: "file", multiple: !0, accept: ".woff2,.woff,.ttf,.otf", onChange: onImport, disabled: !!busy, className: "hidden" }),
                e.jsx("input", { type: "text", value: family, onChange: e => setFamily(e.target.value), placeholder: "Font family name (optional)", className: "px-3 py-2 text-sm rounded-lg bg-[var(--bg-primary)] border border-[var(--border-color)] text-[var(--text-primary)] flex-1 min-w-[180px]" }),
                e.jsx("button", { onClick: () => fileRef.current && fileRef.current.click(), disabled: !!busy, className: "px-4 py-2 text-sm rounded-lg bg-[var(--accent-primary)] text-white font-semibold disabled:opacity-50", children: busy === "import" ? "Importing…" : "Import font files" })
            ] }),
            e.jsx("p", { className: "text-xs text-[var(--text-secondary)] mt-2 leading-snug", children: ".woff2/.woff/.ttf/.otf. Roles come from filenames. Import only fonts you own. Content only — never app chrome." }),
            err && e.jsx("p", { className: "text-xs mt-2", style: { color: "var(--incorrect,#ef4444)" }, children: err })
        ]
    });
};

const SETTINGS_SECTION_ICONS = {
    profile: "M20 21a8 8 0 0 0-16 0 M12 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8",
    appearance: "M12 2C6.5 2 2 6.5 2 12s4.5 10 10 10c.9 0 1.6-.7 1.6-1.7 0-.4-.2-.8-.4-1.1-.3-.3-.4-.7-.4-1.1a1.6 1.6 0 0 1 1.7-1.7h2c3 0 5.5-2.5 5.5-5.5C22 6 17.5 2 12 2z",
    study: "M4 19.5A2.5 2.5 0 0 1 6.5 17H20 M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z",
    reading: "M12 2v20 M8 6l4-4 4 4 M8 18l4 4 4-4",
    ai: "M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9L12 3z",
    data: "M4 6c0-1.7 3.6-3 8-3s8 1.3 8 3-3.6 3-8 3-8-1.3-8-3z M4 6v12c0 1.7 3.6 3 8 3s8-1.3 8-3V6 M4 12c0 1.7 3.6 3 8 3s8-1.3 8-3",
    shortcuts: "M2 6h20v12H2z M6 10h.01M10 10h.01M14 10h.01M18 10h.01M8 14h8"
};
const SettingsSectionIcon = ({id}) => e.jsx("svg", {
    viewBox: "0 0 24 24",
    fill: "none",
    stroke: "currentColor",
    strokeWidth: 2,
    strokeLinecap: "round",
    strokeLinejoin: "round",
    "aria-hidden": "true",
    children: e.jsx("path", { d: SETTINGS_SECTION_ICONS[id] || SETTINGS_SECTION_ICONS.profile })
});

const SETTINGS_ITEM_ICONS = {
    library: "M4 19.5A2.5 2.5 0 0 1 6.5 17H20 M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z",
    screen: "M3 3h18v14H3z M8 21h8 M12 17v4",
    font: "M4 7V4h16v3 M9 20h6 M12 4v16"
};
const SettingsItemIcon = ({id}) => e.jsx("svg", {
    viewBox: "0 0 24 24",
    fill: "none",
    stroke: "currentColor",
    strokeWidth: 2,
    strokeLinecap: "round",
    strokeLinejoin: "round",
    "aria-hidden": "true",
    children: e.jsx("path", { d: SETTINGS_ITEM_ICONS[id] || SETTINGS_ITEM_ICONS.library })
});

// A card that opens a settings sub-page instead of expanding in place.
const SettingsNavCard = ({icon, title, description, badge, onClick}) => e.jsxs("button", {
    type: "button",
    className: "mm-settings-card mm-settings-navcard",
    onClick: onClick,
    children: [ e.jsx("span", {
        className: "mm-settings-card-icon",
        children: icon
    }), e.jsxs("span", {
        className: "mm-settings-card-headtext",
        children: [ e.jsx("span", {
            className: "mm-settings-card-title",
            children: title
        }), description && e.jsx("span", {
            className: "mm-settings-card-desc",
            children: description
        }) ]
    }), badge != null && e.jsx("span", {
        className: "mm-settings-card-badge",
        children: badge
    }), e.jsx("svg", {
        className: "mm-settings-navcard-chevron",
        viewBox: "0 0 24 24",
        fill: "none",
        stroke: "currentColor",
        strokeWidth: 2,
        strokeLinecap: "round",
        strokeLinejoin: "round",
        "aria-hidden": "true",
        children: e.jsx("path", { d: "m9 18 6-6-6-6" })
    }) ]
});

const SettingsSubpage = ({title, description, onBack, children}) => e.jsxs("div", {
    className: "mm-settings-subpage",
    children: [ e.jsxs("div", {
        className: "mm-settings-subpage-head",
        children: [ e.jsx(BackButton, {
            onClick: onBack,
            iconOnly: true,
            label: "Back to settings"
        }), e.jsxs("div", {
            className: "min-w-0",
            children: [ e.jsx("h2", {
                className: "mm-settings-section-title",
                children: title
            }), description && e.jsx("p", {
                className: "mm-settings-section-blurb",
                children: description
            }) ]
        }) ]
    }), e.jsx("div", {
        className: "mm-settings-subpage-body",
        children: children
    }) ]
});

// Legacy tab ids keep old deep links working after the section reshuffle.
const SETTINGS_LEGACY_TAB_MAP = {
    general: "profile",
    profile: "profile",
    appearance: "appearance",
    preferences: "study",
    customization: "study",
    data: "data",
    reading: "reading",
    ai: "ai",
    shortcuts: "shortcuts",
    keyboard: "reading"
};
const normalizeSettingsTab = tab => SETTINGS_LEGACY_TAB_MAP[tab] || "profile";

const UserSettingsScreen = O.memo(({gameLogic: t, onLogout: a, username: s, currentTheme: i, setTheme: n, setGameMode: o, initialTab: l, onBack: back}) => {
    const {resetProgress: m} = t;
    const [w, N] = r.useState({
        activeTab: normalizeSettingsTab(l),
        resettingProgress: !1
    });
    const [query, setQuery] = r.useState("");
    const [subpage, setSubpage] = r.useState(null);
    const D = e => {
        N(t => ({
            ...t,
            ...e
        }));
    }, _ = J(), activeTab = w.activeTab;
    r.useEffect(() => {
        l && (D({
            activeTab: normalizeSettingsTab(l)
        }), setSubpage(null));
    }, [ l ]);
    const resetProgress = async () => {
        _.click(), D({
            resettingProgress: !0
        });
        try {
            await m();
        } finally {
            D({
                resettingProgress: !1
            });
        }
    };
    const sections = [ {
        id: "profile",
        label: "Profile",
        blurb: "How you appear across MingMing.",
        groups: [ {
            items: [ {
                id: "name",
                title: "Display name",
                keywords: "profile username name greeting home",
                node: e.jsx(DisplayNameCard, { username: s })
            } ]
        } ]
    }, {
        id: "appearance",
        label: "Appearance",
        blurb: "The look of the app on this device.",
        groups: [ {
            items: [ {
                id: "theme",
                title: "Theme",
                keywords: "appearance colour color theme light dark surgical champion modern khyber maroon",
                node: e.jsx(ThemeSection, { currentTheme: i, setTheme: n })
            } ]
        } ]
    }, {
        id: "study",
        label: "Study",
        blurb: "Defaults for question-bank sessions.",
        groups: [ {
            title: "Session defaults",
            items: [ {
                id: "session-limit",
                title: "Max questions per session",
                keywords: "limit cap questions session quiz",
                node: e.jsx(SessionQuestionLimitSettings, {})
            }, {
                id: "topic-filter",
                title: "Topic filter",
                keywords: "topic filter session",
                node: e.jsx(TopicFilterSettings, {})
            } ]
        }, {
            title: "Per-bank setup",
            items: [ {
                id: "session-screen",
                title: "Default session screen",
                keywords: "session screen skin appearance bank",
                subtitle: "Session skin for each bank. Defaults to MingMing.",
                node: e.jsx(SettingsNavCard, {
                    icon: e.jsx(SettingsItemIcon, { id: "screen" }),
                    title: "Default session screen",
                    description: "Session skin for each bank. Defaults to MingMing.",
                    onClick: () => {
                        setQuery(""), setSubpage({
                            sectionId: "study",
                            itemId: "session-screen"
                        });
                    }
                }),
                subpage: () => e.jsx(DefaultSessionScreenSettings, { bare: !0 })
            }, {
                id: "library",
                title: "Question bank libraries",
                keywords: "library reference bank link",
                subtitle: "Which library the session Library button opens for each bank.",
                node: e.jsx(SettingsNavCard, {
                    icon: e.jsx(SettingsItemIcon, { id: "library" }),
                    title: "Question bank libraries",
                    description: "Which library the session Library button opens for each bank.",
                    onClick: () => {
                        setQuery(""), setSubpage({
                            sectionId: "study",
                            itemId: "library"
                        });
                    }
                }),
                subpage: () => e.jsx(ReferenceLibrarySettings, { bare: !0 })
            } ]
        } ]
    }, {
        id: "reading",
        label: "Reading & input",
        blurb: "Typography, annotation and keyboard behaviour.",
        groups: [ {
            title: "Typography",
            items: [ {
                id: "content-font",
                title: "Content fonts",
                keywords: "font typography reader",
                subtitle: "Bring your own fonts for article and quiz content.",
                node: e.jsx(SettingsNavCard, {
                    icon: e.jsx(SettingsItemIcon, { id: "font" }),
                    title: "Content fonts",
                    description: "Bring your own fonts for article and quiz content.",
                    onClick: () => {
                        setQuery(""), setSubpage({
                            sectionId: "reading",
                            itemId: "content-font"
                        });
                    }
                }),
                subpage: () => e.jsx(ContentFontCard, { bare: !0 })
            } ]
        }, {
            title: "Annotation",
            items: [ {
                id: "highlight",
                title: "Highlights",
                keywords: "highlight colors colours toolbar wrap slide words",
                node: e.jsx(HighlightSettingsCard, {})
            } ]
        }, {
            title: "Keyboard",
            items: [ {
                id: "keyboard",
                title: "Keyboard",
                keywords: "cursor caret shortcuts keys accessibility",
                node: e.jsx(KeyboardCursorSettingsCard, {})
            } ]
        } ]
    }, {
        id: "ai",
        label: "AI",
        blurb: "Bring your own Gemini key.",
        groups: [ {
            items: [ {
                id: "ai",
                title: "AI features",
                keywords: "gemini api key ai hints explanations prompt template chat system explanation style",
                node: e.jsx(AiSettingsPanel, {})
            } ]
        } ]
    }, {
        id: "data",
        label: "Data & updates",
        blurb: "Backups, storage, updates and the danger zone.",
        groups: [ {
            title: "Backup",
            items: [ {
                id: "backup",
                title: "Backup & restore",
                keywords: "backup export import restore weekly reminder",
                node: e.jsx(BackupCard, {})
            } ]
        }, {
            title: "Storage",
            items: "undefined" === typeof window || window.__TAURI__ ? [] : [ {
                id: "storage",
                title: "Browser storage",
                keywords: "storage browser pwa install quota",
                node: e.jsx(PwaStorageCard, {})
            } ]
        }, {
            title: "App",
            items: [ {
                id: "updates",
                title: "App updates",
                keywords: "update version",
                node: e.jsx(AppUpdatesCard, {})
            } ]
        }, {
            title: "Danger zone",
            items: [ {
                id: "reset",
                title: "Reset progress",
                keywords: "reset delete progress danger",
                node: e.jsx(ResetProgressCard, {
                    onResetProgress: resetProgress,
                    isResetting: w.resettingProgress
                })
            } ]
        } ]
    }, {
        id: "shortcuts",
        label: "Keyboard shortcuts",
        blurb: "Every shortcut across the app, in one place.",
        groups: [ {
            items: [ {
                id: "shortcuts",
                title: "Keyboard shortcuts",
                keywords: "shortcuts keys keyboard help reference",
                node: e.jsx(AppShortcutsCard, {})
            } ]
        } ]
    } ];
    const activeSection = sections.find(section => section.id === activeTab) || sections[0], activeItem = subpage ? (sections.find(section => section.id === subpage.sectionId)?.groups.flatMap(group => group.items).find(item => item.id === subpage.itemId) || null) : null, q = query.trim().toLowerCase(), matches = item => !q || (item.title + " " + (item.keywords || "")).toLowerCase().includes(q);
    const results = q ? sections.map(section => ({
        ...section,
        groups: section.groups.map(group => ({
            ...group,
            items: group.items.filter(matches)
        })).filter(group => group.items.length)
    })).filter(section => section.groups.length) : [];
    const resultCount = results.reduce((total, section) => total + section.groups.reduce((sum, group) => sum + group.items.length, 0), 0);
    const renderGroups = groups => groups.filter(group => group.items.length).map((group, index) => e.jsxs("div", {
        className: "mm-settings-group",
        children: [ group.title && e.jsx("h3", {
            className: "mm-settings-group-title",
            children: group.title
        }), e.jsx("div", {
            className: "mm-settings-stack",
            children: group.items.map(item => e.jsx(e.Fragment, {
                children: item.node
            }, item.id))
        }) ]
    }, (group.title || "group") + index));
    return e.jsxs("div", {
        className: "h-full flex flex-col overflow-hidden mm-tab-root bg-[var(--bg-primary)]",
        children: [ e.jsx("div", {
            className: "mm-settings-header",
            children: e.jsx(TabPageHeader, {
                onBack: back,
                icon: e.jsxs("svg", {
                    viewBox: "0 0 24 24",
                    fill: "none",
                    stroke: "currentColor",
                    strokeWidth: 2,
                    strokeLinecap: "round",
                    strokeLinejoin: "round",
                    "aria-hidden": "true",
                    children: [ e.jsx("path", {
                        d: "M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.38a2 2 0 0 0-.73-2.73l-.15-.09a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z"
                    }), e.jsx("circle", { cx: 12, cy: 12, r: 3 }) ]
                }),
                title: "Settings",
                subtitle: "Appearance, study defaults and data",
                actions: e.jsx("div", {
                    className: "mm-settings-header-search mm-tab-header-search",
                    children: e.jsx(TabSearchBar, {
                        placeholder: "Search settings",
                        value: query,
                        onChange: ev => {
                            setQuery(ev.target.value), setSubpage(null);
                        }
                    })
                })
            })
        }), e.jsx("div", {
            className: "flex-1 overflow-y-auto",
            children: e.jsxs("div", {
                className: "mm-settings-shell animate-slideUp px-4 sm:px-6 lg:px-8 py-4 md:py-8",
                children: [ e.jsxs("div", {
                    className: "mm-settings-layout",
                children: [ e.jsx("nav", {
                    className: "mm-settings-nav",
                    "aria-label": "Settings sections",
                    children: sections.map(section => e.jsxs("button", {
                        type: "button",
                        onClick: () => {
                            D({
                                activeTab: section.id
                            }), setQuery(""), setSubpage(null);
                        },
                        className: "mm-settings-nav-item" + (section.id === activeTab && !q ? " is-active" : ""),
                        "aria-current": section.id === activeTab && !q ? "page" : void 0,
                        children: [ e.jsx(SettingsSectionIcon, { id: section.id }), e.jsx("span", {
                            children: section.label
                        }) ]
                    }, section.id))
                }), e.jsxs("div", {
                    className: "mm-settings-content",
                    children: [ q || activeItem ? null : e.jsx("div", {
                        className: "mm-settings-section-head",
                        children: e.jsxs(e.Fragment, {
                            children: [ e.jsx("h2", {
                                className: "mm-settings-section-title",
                                children: q ? "Search results" : activeSection.label
                            }), e.jsx("p", {
                                className: "mm-settings-section-blurb",
                                children: q ? resultCount + " match" + (1 === resultCount ? "" : "es") + ' for "' + query.trim() + '"' : activeSection.blurb
                            }) ]
                        })
                    }), q ? results.length ? results.map(section => e.jsxs("div", {
                        className: "mm-settings-search-section",
                        children: [ e.jsx("div", {
                            className: "mm-settings-search-label",
                            children: section.label
                        }), renderGroups(section.groups) ]
                    }, section.id)) : e.jsx("div", {
                        className: "mm-settings-empty",
                        children: "No settings match that search."
                    }) : activeItem && activeItem.subpage ? e.jsx(SettingsSubpage, {
                        title: activeItem.title,
                        description: activeItem.subtitle,
                        onBack: () => setSubpage(null),
                        children: activeItem.subpage()
                    }) : renderGroups(activeSection.groups) ]
                }) ]
            }) ]
        })
    }) ]
});
});

UserSettingsScreen.displayName = "ProfilePage";

export { UserSettingsScreen as default };