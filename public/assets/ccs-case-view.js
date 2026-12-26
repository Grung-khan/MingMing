// ----------------------------------------------------------------
// ccs-case-view.js — CCS case workspace (intake-adjacent UI)
// ----------------------------------------------------------------
// Dense EMR-style workspace for one CCS clinical case. Owns the
// mutable engine state for the mounted case and renders the four
// action surfaces (H&P, order/chart, reevaluate, location), the
// final-orders phase, practice-only hints and active-case saving.
//
// Exports: CaseWorkspace, Modal, FormattedText, VitalValue, formatClockSeconds
// Imports: vendor.js, ccs-engine.js, index.js (toastApi), logger.js
// Used by: ccs-screen.js
// ----------------------------------------------------------------

import {
    r as React,
    b as jsxRuntime,
    X as XIcon,
    aX as ArrowLeftIcon,
    b0 as ClockIcon,
    b7 as MapPinIcon,
    a7 as AlertTriangleIcon,
    B as CheckIcon,
    an as ChevronDownIcon,
    aQ as ChevronRightIcon,
    c0 as CalendarIcon,
    bk as HelpCircleIcon,
    bg as RotateCcwIcon,
    aZ as TrashIcon
} from "./vendor.js";
import { toastApi } from "./toast.js";
import { logger } from "./logger.js";

const jsx = jsxRuntime.jsx;
const jsxs = jsxRuntime.jsxs;

const CTABS = [
    ["order", "Order Sheet"],
    ["notes", "Progress Notes"],
    ["vitals", "Vital Signs"],
    ["lab", "Lab Reports"],
    ["imaging", "Imaging"],
    ["other", "Other Tests"],
    ["tx", "Treatment Record"]
];

const LOG_KIND_LABELS = {
    intro: "Case Introduction",
    hx: "Interval history",
    exam: "Physical examination",
    crit: "Patient update",
    update: "Patient update",
    help: "Learning hint",
    order: "Order",
    cancel: "Cancel / discontinue",
    result: "Result",
    move: "Location",
    sys: "System"
};

const IMAGING_RE = /x-?ray|radiograph|\bct\b|ct |mri|ultraso|sonogra|echo|angiogra|doppler|mammo|dexa|scan|fluoroscop|imaging|v\/q/i;

export function formatClockSeconds(totalSeconds) {
    const safe = Math.max(0, Math.floor(Number(totalSeconds) || 0));
    const h = Math.floor(safe / 3600);
    const m = Math.floor((safe % 3600) / 60);
    const s = safe % 60;
    if (h > 0) return `${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
    return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

function fmtTargetMinutes(m) {
    const n = Number(m);
    if (!Number.isFinite(n)) return String(m);
    if (n < 60) return `${Math.round(n)} min`;
    if (n < 1440) return `${Math.round(n / 6) / 10} h`;
    const d = Math.round(n / 144) / 10;
    return `${d} ${d === 1 ? "day" : "days"}`;
}

export function FormattedText({ text, className }) {
    const raw = String(text == null ? "" : text);
    const lines = raw.split("\n");
    const renderLine = (line, li) => {
        const out = [];
        const re = /\{([^}]*)\}/g;
        let last = 0;
        let m;
        while ((m = re.exec(line))) {
            if (m.index > last) out.push(line.slice(last, m.index));
            out.push(jsx("strong", { className: "ccs-hl", children: m[1] }, `hl-${li}-${m.index}`));
            last = re.lastIndex;
        }
        if (last < line.length) out.push(line.slice(last));
        return out.length ? out : [""];
    };
    return jsx("span", {
        className: className || "ccs-fmt",
        children: lines.map((line, i) =>
            jsx("span", {
                className: "ccs-fmt-line",
                children: [i > 0 ? jsx("br", {}) : null, ...renderLine(line, i)]
            }, `line-${i}`)
        )
    });
}

export function VitalValue({ value }) {
    const raw = String(value == null ? "" : value);
    const abnormal = /!$/.test(raw);
    const clean = abnormal ? raw.replace(/!+$/, "") : raw;
    if (abnormal) return jsx("strong", { className: "ccs-abn", children: clean });
    return jsx("span", { children: clean });
}

function splitBp(bp) {
    const parts = String(bp == null ? "" : bp).split("/");
    return [parts[0] ?? "", parts[1] ?? ""];
}

function vitalText(v) {
    const o = v || {};
    const [sys, dia] = splitBp(o.BP);
    return [
        ["Temperature", o.T, "°C"],
        ["Pulse", o.HR, "beats/min"],
        ["Blood pressure (systolic)", sys, "mm Hg"],
        ["Blood pressure (diastolic)", dia, "mm Hg"],
        ["Respiratory rate", o.RR, "/minute"],
        ["SpO2", String(o.SpO2 ?? "").replace(/\s*%(!?)$/, "$1"), "%"]
    ];
}

function vitalOutOfRange(key, raw) {
    const rawText = String(raw == null ? "" : raw);
    const clean = rawText.replace(/!+$/, "");
    if (/!$/.test(rawText)) return true;
    const n = parseFloat(clean);
    if (!Number.isFinite(n)) return false;
    const k = String(key || "").toLowerCase();
    const canonical = (k === "t" || k.startsWith("temp")) ? "T"
        : (k === "hr" || k.startsWith("pulse")) ? "HR"
        : (k === "rr" || k.startsWith("resp")) ? "RR"
        : (k.startsWith("spo2")) ? "SpO2"
        : key;
    if (canonical === "T") return n < 36 || n > 37.8;
    if (canonical === "HR") return n < 60 || n > 100;
    if (canonical === "RR") return n < 12 || n > 20;
    if (canonical === "SpO2") return n < 95;
    return false;
}

function normalizeVitals(raw) {
    if (Array.isArray(raw)) {
        return {
            T: raw[0] ?? "",
            HR: raw[1] ?? "",
            BP: raw[2] ?? "",
            RR: raw[3] ?? "",
            SpO2: raw[4] ?? ""
        };
    }
    return raw && typeof raw === "object" ? raw : {};
}

function Modal({ open, title, onClose, children, footer, size = "md", dismissible = true }) {
    const dialogRef = React.useRef(null);
    const previousFocusRef = React.useRef(null);
    const onCloseRef = React.useRef(onClose);
    const dismissibleRef = React.useRef(dismissible);
    onCloseRef.current = onClose;
    dismissibleRef.current = dismissible;
    const titleId = React.useId ? React.useId() : "ccs-dialog-title";

    React.useEffect(() => {
        if (!open || typeof document === "undefined") return undefined;
        previousFocusRef.current = document.activeElement;
        const dialog = dialogRef.current;
        const getFocusable = () => {
            if (!dialog) return [];
            return Array.from(dialog.querySelectorAll(
                'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
            )).filter(el => el && !el.hidden);
        };
        const timer = setTimeout(() => {
            const focusable = getFocusable();
            const preferred = dialog ? dialog.querySelector("[data-autofocus]") : null;
            if (preferred && typeof preferred.focus === "function") preferred.focus();
            else if (focusable.length) focusable[0].focus();
        }, 0);
        const onKeyDown = event => {
            if (event.key === "Escape" && dismissibleRef.current && typeof onCloseRef.current === "function") {
                event.preventDefault();
                event.stopPropagation();
                onCloseRef.current();
                return;
            }
            if (event.key !== "Tab") return;
            const focusable = getFocusable();
            if (!focusable.length) {
                event.preventDefault();
                return;
            }
            const first = focusable[0];
            const last = focusable[focusable.length - 1];
            if (event.shiftKey && document.activeElement === first) {
                event.preventDefault();
                last.focus();
            } else if (!event.shiftKey && document.activeElement === last) {
                event.preventDefault();
                first.focus();
            }
        };
        document.addEventListener("keydown", onKeyDown, true);
        return () => {
            clearTimeout(timer);
            document.removeEventListener("keydown", onKeyDown, true);
            const prior = previousFocusRef.current;
            if (prior && typeof prior.focus === "function") {
                try { prior.focus(); } catch (_) {}
            }
        };
    }, [open]);

    if (!open) return null;
    return jsx("div", {
        className: "ccs-modal-backdrop",
        onMouseDown: event => {
            if (event.target === event.currentTarget && dismissible && typeof onClose === "function") onClose();
        },
        children: jsxs("div", {
            ref: dialogRef,
            className: `ccs-modal ccs-modal-${size}`,
            role: "dialog",
            "aria-modal": "true",
            "aria-labelledby": title ? titleId : undefined,
            children: [
                jsxs("div", {
                    className: "ccs-modal-head",
                    children: [
                        jsx("h2", { id: titleId, className: "ccs-modal-title", children: title }),
                        dismissible && typeof onClose === "function" ? jsx("button", {
                            type: "button",
                            className: "ccs-icon-btn",
                            "aria-label": "Close dialog",
                            onClick: onClose,
                            children: jsx(XIcon, { size: 18 })
                        }) : null
                    ]
                }),
                jsx("div", { className: "ccs-modal-body", children }),
                footer ? jsx("div", { className: "ccs-modal-foot", children: footer }) : null
            ]
        })
    });
}

function ConfirmDialog({ open, title, message, confirmLabel = "Confirm", cancelLabel = "Cancel", danger = false, onConfirm, onCancel, confirmDisabled = false }) {
    return jsx(Modal, {
        open,
        title,
        onClose: onCancel,
        size: "sm",
        footer: jsxs(React.Fragment, {
            children: [
                jsx("button", { type: "button", className: "ccs-btn", onClick: onCancel, children: cancelLabel }),
                jsx("button", {
                    type: "button",
                    className: `ccs-btn ${danger ? "ccs-btn-danger" : "ccs-btn-primary"}`,
                    onClick: onConfirm,
                    disabled: confirmDisabled,
                    children: confirmLabel
                })
            ]
        }),
        children: jsx("div", { className: "ccs-confirm-msg", children: message })
    });
}

function CcsIconButton({ label, onClick, disabled, active, children, badge }) {
    return jsx("button", {
        type: "button",
        className: `ccs-nav-action${active ? " ccs-active" : ""}`,
        onClick,
        disabled,
        "aria-label": label,
        "aria-pressed": active ? "true" : undefined,
        children: jsxs(React.Fragment, {
            children: [
                jsx("span", { className: "ccs-nav-icon", "aria-hidden": "true", children }),
                jsx("span", { className: "ccs-nav-text", children: label }),
                badge ? jsx("span", { className: "ccs-badge", children: badge }) : null
            ]
        })
    });
}

function hasCaseResultFor(engine, rMap, id) {
    if (!rMap || typeof rMap !== "object") return false;
    if (Object.prototype.hasOwnProperty.call(rMap, id)) return true;
    try {
        const equivalents = typeof engine.alts === "function" ? engine.alts(id) : [];
        return Array.isArray(equivalents) && equivalents.some(k => Object.prototype.hasOwnProperty.call(rMap, k));
    } catch (_) {
        return false;
    }
}

function resultsFor(engine, state, kind) {
    const rMap = state && state.c && state.c.r ? state.c.r : {};
    return state.orders
        .filter(o => {
            if (!o || o.x || !o.text) return false;
            const O = engine.O[o.id] || {};
            const c = O.c || "";
            const hasCaseResult = hasCaseResultFor(engine, rMap, o.id);
            if (!/[LIPC]/.test(c) && !hasCaseResult) return false;
            if (kind === "lab") return c === "L";
            const isImg = c === "I" || (c !== "L" && IMAGING_RE.test(String(O.n || "")));
            if (kind === "imaging") return c !== "L" && isImg;
            return c !== "L" && !isImg;
        })
        .sort((a, b) => b.ready - a.ready);
}

function unreadResults(engine, state) {
    const rMap = state && state.c && state.c.r ? state.c.r : {};
    return state.orders.filter(o => {
        if (!o || o.x || !o.text || o.seen) return false;
        const O = engine.O[o.id] || {};
        return /[LIPC]/.test(O.c || "") || hasCaseResultFor(engine, rMap, o.id);
    });
}

function pendingOrders(state) {
    return state.orders.filter(o => o && !o.x && !o.text);
}

function canCancelOrStop(engine, state, o) {
    if (!o || o.x || o.stoppedAt != null) return false;
    const O = engine.O[o.id] || {};
    if (!o.text) return true;
    return /[MN]/.test(O.c || "") && o.administration !== "once";
}

function canStopPreexisting(engine, state, o) {
    return canCancelOrStop(engine, state, o);
}

function reportText(format, o) {
    if (o.x) return "Cancelled";
    if (o.stoppedAt != null) return "Discontinued";
    const O = (o && o.id) || "";
    return O && format ? format(o) : "";
}

function PEDialog({ engine, getState, onApply, onClose }) {
    const st = getState();
    const isDisabled = st.phase !== "run";
    const [selected, setSelected] = React.useState({});
    const [ihx, setIhx] = React.useState(false);
    const [step, setStep] = React.useState("select");
    const [findings, setFindings] = React.useState([]);
    const [startClock, setStartClock] = React.useState(engine.clock(st));

    const peSystems = engine.PE_SYSTEMS || [];
    const ids = Object.keys(selected).filter(k => selected[k]);
    const ihxCost = ihx ? 2 : 0;
    const peCost = peSystems.reduce((sum, p) => sum + (selected[p[0]] ? Number(p[2]) || 0 : 0), 0);
    const totalMins = ihxCost + peCost;
    const half = Math.ceil(peSystems.length / 2);
    const cols = [peSystems.slice(0, half), peSystems.slice(half)];

    const toggle = id => setSelected(prev => ({ ...prev, [id]: !prev[id] }));
    const clear = () => { setSelected({}); setIhx(false); };

    const confirm = () => {
        if (isDisabled) return;
        if (!ihx && !ids.length) {
            toastApi.error("Select at least one option.");
            return;
        }
        setStartClock(engine.clock(getState()));
        setStep("confirm");
    };

    const apply = () => {
        const result = onApply({ systems: ids, ihx });
        setFindings(result && Array.isArray(result.entries) ? result.entries : []);
        setStep("findings");
    };

    let body;
    let footer;
    if (step === "select") {
        body = jsxs("div", {
            className: "ccs-pe-select",
            children: [
                isDisabled ? jsx("p", { className: "ccs-warning-line", role: "status", children: "The case is ending — new history and examinations are no longer available." }) : null,
                jsx("div", {
                    className: "ccs-pe-box",
                    children: jsx("label", {
                        className: "ccs-check ccs-check-strong",
                        children: [
                            jsx("input", { type: "checkbox", checked: ihx, disabled: isDisabled, onChange: e => setIhx(e.target.checked) }),
                            jsx("span", { children: "Interval / follow-up history" }),
                            jsx("small", { children: "2 min" })
                        ]
                    })
                }),
                jsx("div", {
                    className: "ccs-pe-grid",
                    children: cols.map((col, ci) => jsx("div", {
                        className: "ccs-pe-col",
                        children: col.map(p => jsxs("label", {
                            className: `ccs-check${st.pe[p[0]] != null ? " ccs-done" : ""}`,
                            children: [
                                jsx("input", { type: "checkbox", checked: !!selected[p[0]], disabled: isDisabled, onChange: () => toggle(p[0]) }),
                                jsx("span", { children: p[1] }),
                                jsx("small", { children: `${p[2]} min${st.pe[p[0]] != null ? " · done" : ""}` })
                            ]
                        }, p[0]))
                    }, ci))
                })
            ]
        });
        footer = jsxs(React.Fragment, {
            children: [
                jsx("button", { type: "button", className: "ccs-btn", onClick: clear, disabled: isDisabled, children: "Clear" }),
                jsx("button", { type: "button", className: "ccs-btn", onClick: onClose, children: "Cancel" }),
                jsx("button", { type: "button", className: "ccs-btn ccs-btn-primary", onClick: confirm, disabled: isDisabled, children: "OK" })
            ]
        });
    } else if (step === "confirm") {
        const rows = [];
        if (ihx) rows.push(["Interval / follow-up history", "2 min"]);
        peSystems.forEach(p => { if (selected[p[0]]) rows.push([p[1], `${p[2]} min`]); });
        body = jsxs("div", {
            className: "ccs-confirm-list",
            children: [
                jsx("p", { className: "ccs-muted", children: "Confirm History & Physical choices" }),
                jsx("ul", { children: rows.map((r, i) => jsxs("li", { children: [jsx("span", { children: r[0] }), jsx("strong", { children: r[1] })] }, i)) }),
                jsx("p", { className: "ccs-confirm-total", children: `Total time: ${totalMins} min` }),
                jsx("p", { className: "ccs-confirm-total", children: `Clock will advance to: ${engine.clock(st, st.t + totalMins)}` })
            ]
        });
        footer = jsxs(React.Fragment, {
            children: [
                jsx("button", { type: "button", className: "ccs-btn", onClick: () => setStep("select"), children: "Back" }),
                jsx("button", { type: "button", className: "ccs-btn ccs-btn-primary", onClick: apply, children: "Confirm" })
            ]
        });
    } else {
        body = jsxs("div", {
            className: "ccs-findings",
            children: [
                jsx("p", { className: "ccs-muted", children: `Recorded at ${startClock}` }),
                findings.length
                    ? findings.map((entry, i) => jsx("div", {
                        className: "ccs-finding-entry",
                        children: jsx(FormattedText, { text: entry })
                    }, i))
                    : jsx("p", { className: "ccs-muted", children: "No findings recorded." })
            ]
        });
        footer = jsx("button", { type: "button", className: "ccs-btn ccs-btn-primary", onClick: onClose, children: "Close" });
    }

    return jsx(Modal, {
        open: true,
        title: "Interval Hx or PE",
        onClose,
        size: "lg",
        footer,
        children: body
    });
}

function ReevaluateDialog({ engine, getState, onApply, onClose }) {
    const st = getState();
    const base = Number(st.c && st.c.st) || 480;
    const currentAbs = base + (st.t || 0);
    const currentDay = Math.floor(currentAbs / 1440) + 1;
    const currentHour = Math.floor((currentAbs % 1440) / 60);
    const currentMinute = currentAbs % 60;
    const [mode, setMode] = React.useState("in");
    const [day, setDay] = React.useState(currentDay);
    const [hour, setHour] = React.useState(currentHour);
    const [minute, setMinute] = React.useState(currentMinute);
    const [amount, setAmount] = React.useState(1);
    const [unit, setUnit] = React.useState(1);
    const [error, setError] = React.useState("");

    if (st.phase !== "run") {
        return jsx(Modal, {
            open: true,
            title: "Reevaluate",
            onClose,
            size: "sm",
            footer: jsx("button", { type: "button", className: "ccs-btn ccs-btn-primary", onClick: onClose, children: "Close" }),
            children: jsx("p", { className: "ccs-muted", children: "The clock is stopped — the case is ending." })
        });
    }

    const dayButtons = [];
    for (let d = 1; d <= 67; d += 1) dayButtons.push(d);

    const apply = () => {
        setError("");
        let delta = 0;
        if (mode === "on") {
            const dv = Number(day), hv = Number(hour), mv = Number(minute);
            if (!Number.isFinite(dv) || !Number.isFinite(hv) || !Number.isFinite(mv) || dv < 1 || hv < 0 || hv > 23 || mv < 0 || mv > 59) {
                setError("Choose a valid day and time after the current clock.");
                return;
            }
            const targetAbs = (dv - 1) * 1440 + hv * 60 + mv;
            delta = targetAbs - currentAbs;
            if (!(delta > 0)) {
                setError("Choose a time after the current clock.");
                return;
            }
        } else if (mode === "in") {
            const n = Number(amount);
            if (!Number.isFinite(n) || n < 1 || Math.floor(n) !== n) {
                setError("Enter a number of 1 or more.");
                return;
            }
            delta = n * Number(unit);
        }
        onApply({ mode, delta, amount: Number(amount), unit: Number(unit) });
    };

    const body = jsxs("div", {
        className: "ccs-reeval",
        children: [
            jsxs("div", {
                className: "ccs-reeval-cal",
                children: [
                    jsxs("h3", { children: [jsx(CalendarIcon, { size: 16 }), " Calendar"] }),
                    jsx("div", {
                        className: "ccs-cal-grid",
                        children: dayButtons.map(d => jsx("button", {
                            type: "button",
                            className: `ccs-cal-day${Number(day) === d ? " ccs-on" : ""}${d === currentDay ? " ccs-today" : ""}`,
                            onClick: () => { setMode("on"); setDay(d); },
                            "aria-label": `Day ${d}`,
                            "aria-pressed": Number(day) === d ? "true" : "false",
                            children: d
                        }, d))
                    })
                ]
            }),
            jsxs("div", {
                className: "ccs-reeval-controls",
                children: [
                    jsxs("label", {
                        className: "ccs-radio-row",
                        children: [
                            jsx("input", { type: "radio", name: "ccs-rv-mode", value: "on", checked: mode === "on", onChange: () => setMode("on") }),
                            jsx("span", { children: "On" }),
                            jsx("span", { children: "Day" }),
                            jsx("input", { type: "number", min: 1, value: day, onChange: e => { setMode("on"); setDay(e.target.value); }, "aria-label": "Day" }),
                            jsx("span", { children: "Hour" }),
                            jsx("input", { type: "number", min: 0, max: 23, value: hour, onChange: e => { setMode("on"); setHour(e.target.value); }, "aria-label": "Hour" }),
                            jsx("span", { children: "Minute" }),
                            jsx("input", { type: "number", min: 0, max: 59, value: minute, onChange: e => { setMode("on"); setMinute(e.target.value); }, "aria-label": "Minute" })
                        ]
                    }),
                    jsxs("label", {
                        className: "ccs-radio-row",
                        children: [
                            jsx("input", { type: "radio", name: "ccs-rv-mode", value: "in", checked: mode === "in", onChange: () => setMode("in") }),
                            jsx("span", { children: "In" }),
                            jsx("button", { type: "button", className: "ccs-stepper", onClick: () => { setMode("in"); setAmount(a => Math.max(1, (Number(a) || 1) - 1)); }, "aria-label": "Decrease" , children: "−" }),
                            jsx("input", { type: "number", min: 1, value: amount, onChange: e => { setMode("in"); setAmount(e.target.value); }, "aria-label": "Amount" }),
                            jsx("button", { type: "button", className: "ccs-stepper", onClick: () => { setMode("in"); setAmount(a => Math.max(0, (Number(a) || 0)) + 1); }, "aria-label": "Increase", children: "+" }),
                            jsx("select", {
                                value: unit,
                                onChange: e => { setMode("in"); setUnit(Number(e.target.value)); },
                                "aria-label": "Time unit",
                                children: [
                                    jsx("option", { value: 1, children: "minutes" }),
                                    jsx("option", { value: 60, children: "hours" }),
                                    jsx("option", { value: 1440, children: "days" }),
                                    jsx("option", { value: 10080, children: "weeks" })
                                ]
                            })
                        ]
                    }),
                    jsx("label", {
                        className: "ccs-radio-row",
                        children: [
                            jsx("input", { type: "radio", name: "ccs-rv-mode", value: "next", checked: mode === "next", onChange: () => setMode("next") }),
                            jsx("span", { children: "With next available result" })
                        ]
                    }),
                    jsx("label", {
                        className: "ccs-radio-row",
                        children: [
                            jsx("input", { type: "radio", name: "ccs-rv-mode", value: "need", checked: mode === "need", onChange: () => setMode("need") }),
                            jsx("span", { children: "Call / see me as needed" })
                        ]
                    })
                ]
            })
        ]
    });

    return jsx(Modal, {
        open: true,
        title: "Obtain Results or See Patient Later",
        onClose,
        size: "lg",
        footer: jsxs(React.Fragment, {
            children: [
                jsx("button", { type: "button", className: "ccs-btn", onClick: onClose, children: "Cancel" }),
                jsx("button", { type: "button", className: "ccs-btn ccs-btn-primary", onClick: apply, children: "Continue" })
            ]
        }),
        children: jsxs("div", {
            children: [
                jsx("p", { className: "ccs-muted", children: `Current clock: ${engine.clock(st)}` }),
                error ? jsx("p", { className: "ccs-error-line", role: "alert", children: error }) : null,
                body
            ]
        })
    });
}

function LocationDialog({ engine, getState, onMove, onClose }) {
    const st = getState();
    const [selected, setSelected] = React.useState(null);
    const [confirmHome, setConfirmHome] = React.useState(false);
    const [error, setError] = React.useState("");
    const allowed = (engine.MOVES[st.loc] || []).slice();
    const locationKeys = Object.keys(engine.LOCATIONS || {});
    const outpatient = locationKeys.filter(k => k === "home" || k === "office");
    const inpatient = locationKeys.filter(k => k !== "home" && k !== "office");
    const ending = st.phase !== "run";
    const moveHint = loc => {
        const cost = Number(engine.MOVE_COST[loc]) || 0;
        return cost ? `${cost} min` : "";
    };
    const attemptMove = target => {
        if (!target) return;
        const result = onMove(target);
        if (result && result.err) {
            setError(result.err);
            toastApi.error(result.err);
            return;
        }
        onClose();
    };
    const handleConfirm = () => {
        if (!selected) return;
        if (selected === "home" && !confirmHome) {
            setConfirmHome(true);
            return;
        }
        attemptMove(selected);
    };
    const tile = loc => {
        const disabled = ending || loc === st.loc || allowed.indexOf(loc) < 0;
        return jsxs("button", {
            type: "button",
            className: `ccs-loc-tile${loc === st.loc ? " ccs-current" : ""}${selected === loc ? " ccs-on" : ""}`,
            disabled,
            "aria-pressed": selected === loc ? "true" : "false",
            onClick: () => { setSelected(loc); setConfirmHome(false); setError(""); },
            children: [
                jsx(MapPinIcon, { size: 18, "aria-hidden": "true" }),
                jsxs("span", { children: [
                    jsx("strong", { children: engine.LOCATIONS[loc] }),
                    jsx("small", { children: loc === st.loc ? "Current location" : moveHint(loc) })
                ] })
            ]
        }, loc);
    };

    return jsx(Modal, {
        open: true,
        title: "Change Location",
        onClose,
        size: "md",
        footer: jsxs(React.Fragment, {
            children: [
                jsx("button", { type: "button", className: "ccs-btn", onClick: onClose, children: "Close" }),
                jsx("button", {
                    type: "button",
                    className: "ccs-btn ccs-btn-primary",
                    disabled: !selected || ending,
                    onClick: handleConfirm,
                    children: confirmHome ? "Confirm Discharge Home" : "Change Location"
                })
            ]
        }),
        children: jsxs("div", {
            children: [
                ending ? jsx("p", { className: "ccs-warning-line", children: "The case is ending — location can no longer be changed." }) : null,
                error ? jsx("p", { className: "ccs-error-line", role: "alert", children: error }) : null,
                jsx("p", { className: "ccs-muted", children: `Current: ${engine.LOCATIONS[st.loc] || st.loc} · ${engine.clock(st)}` }),
                jsxs("div", {
                    className: "ccs-loc-groups",
                    children: [
                        jsxs("div", { children: [jsx("h3", { children: "Inpatient" }), jsx("div", { className: "ccs-loc-grid", children: inpatient.map(tile) })] }),
                        jsxs("div", { children: [jsx("h3", { children: "Outpatient" }), jsx("div", { className: "ccs-loc-grid", children: outpatient.map(tile) })] })
                    ]
                }),
                confirmHome ? jsx("p", { className: "ccs-warning-line", children: "Discharge the patient home? Complete follow-up and counseling orders before sending the patient home." }) : null
            ]
        })
    });
}

function IntakeModals({ caseObj, engine, onDone }) {
    const [step, setStep] = React.useState(0);
    const v = normalizeVitals(caseObj.v);
    const initialClock = { c: caseObj, t: 0 };
    const clockText = engine.clock(initialClock);
    const next = () => setStep(s => s + 1);
    const finishIntake = () => {
        if (typeof onDone === "function") onDone();
        else setStep(3);
    };

    if (step === 0) {
        return jsx(Modal, {
            open: true,
            title: "Case Introduction",
            size: "md",
            dismissible: false,
            footer: jsx("button", { type: "button", className: "ccs-btn ccs-btn-primary", onClick: next, "data-autofocus": true, children: "OK" }),
            children: jsxs("div", {
                className: "ccs-intake",
                children: [
                    jsx("p", { className: "ccs-intake-meta", children: `${clockText} · ${engine.LOCATIONS[caseObj.loc] || caseObj.loc}` }),
                    jsx("div", { className: "ccs-intake-body", children: jsx(FormattedText, { text: caseObj.vig }) })
                ]
            })
        });
    }
    if (step === 1) {
        const rawBp = String(v.BP == null ? "" : v.BP);
        const bpFlagged = /!$/.test(rawBp);
        const [sys, dia] = splitBp(rawBp.replace(/!+$/, ""));
        const rows = [
            ["Temperature", v.T, "°C"],
            ["Pulse", v.HR, "beats/min"],
            ["Respiratory rate", v.RR, "/minute"],
            ["Blood pressure, systolic", sys + (bpFlagged ? "!" : ""), "mm Hg"],
            ["Blood pressure, diastolic", dia + (bpFlagged ? "!" : ""), "mm Hg"],
            ["SpO2", String(v.SpO2 ?? "").replace(/\s*%(!?)$/, "$1"), "%"]
        ];
        return jsx(Modal, {
            open: true,
            title: "Initial Vital Signs",
            size: "md",
            dismissible: false,
            footer: jsx("button", { type: "button", className: "ccs-btn ccs-btn-primary", onClick: next, "data-autofocus": true, children: "OK" }),
            children: jsxs("div", {
                className: "ccs-intake",
                children: [
                    jsx("p", { className: "ccs-intake-meta", children: clockText }),
                    jsx("table", {
                        className: "ccs-vital-table",
                        children: jsx("tbody", {
                            children: rows.map(([label, value, unit]) => jsxs("tr", {
                                className: vitalOutOfRange(label, value) ? "ccs-abnormal-row" : "",
                                children: [
                                    jsx("th", { children: label }),
                                    jsx("td", { children: jsxs(React.Fragment, { children: [jsx(VitalValue, { value: String(value ?? "") }), ` ${unit}`] }) })
                                ]
                            }, label))
                        })
                    }),
                    caseObj.vx ? jsxs("p", { className: "ccs-extra-vital", children: ["Other: ", jsx(FormattedText, { text: caseObj.vx })] }) : null,
                    jsx("p", { className: "ccs-muted ccs-small", children: "Values marked in red are flagged abnormal for review." })
                ]
            })
        });
    }
    return jsx(Modal, {
        open: true,
        title: "Initial History",
        size: "md",
        dismissible: false,
        footer: jsx("button", { type: "button", className: "ccs-btn ccs-btn-primary", onClick: finishIntake, "data-autofocus": true, children: "Start Case" }),
        children: jsxs("div", {
            className: "ccs-intake",
            children: [
                jsx("p", { className: "ccs-intake-meta", children: clockText }),
                jsx("div", { className: "ccs-intake-body", children: jsx(FormattedText, { text: caseObj.hx || "No initial history recorded." }) })
            ]
        })
    });
}

export { IntakeModals };

function statusLabel(st) {
    switch (String(st || "").toLowerCase()) {
        case "on time": return "On time";
        case "done": return "Done";
        case "late": return "Late";
        case "missed": return "Missed";
        case "not done": return "Not done";
        default: return st ? String(st) : "Missed";
    }
}

function statusClass(st) {
    const s = String(st || "").toLowerCase();
    if (s === "on time" || s === "done") return "is-done";
    if (s === "late") return "is-late";
    return "is-missed";
}

export function CaseDebrief({
    engine,
    caseObj,
    state,
    score,
    review,
    mode = "practice",
    hints = 0,
    embedded = false,
    onRetry,
    onNext,
    onClose
}) {
    const sc = score && typeof score === "object" ? score : { total: 0, base: 0, penalty: 0, items: [], pen: [], dxOk: false };
    const rv = review && typeof review === "object" ? review : {};
    const total = Math.max(0, Math.min(100, Math.round(Number(sc.total) || 0)));
    const band = total >= 80 ? "is-good" : total >= 60 ? "is-mid" : "is-low";
    const hintsUsed = Math.max(0, Number(hints) || 0);
    const attemptLabel = hintsUsed > 0
        ? `Practice · assisted (${hintsUsed} hint${hintsUsed === 1 ? "" : "s"})`
        : mode === "exam"
            ? "Exam · unassisted"
            : "Practice · no hints";
    const expectedDx = String(caseObj?.dx || "");
    const enteredDx = String(state?.dx || "").trim();
    const dxOk = sc.dxOk != null ? !!sc.dxOk : !!rv.dxOk;
    const items = Array.isArray(sc.items) ? sc.items : [];
    const groupOrder = [];
    const grouped = new Map();
    for (const item of items) {
        const grp = item && item.grp ? String(item.grp) : "Other";
        if (!grouped.has(grp)) {
            grouped.set(grp, []);
            groupOrder.push(grp);
        }
        grouped.get(grp).push(item);
    }
    const penalties = Array.isArray(sc.pen) ? sc.pen : [];
    const priorities = Array.isArray(rv.priorities) ? rv.priorities : [];
    const updates = Array.isArray(rv.updates) ? rv.updates : [];
    const response = rv.response && typeof rv.response === "object" ? rv.response : null;
    const orderName = id => {
        if (engine && engine.O && engine.O[id] && engine.O[id].n) return engine.O[id].n;
        return String(id || "");
    };
    const orderList = (list, emptyText) => {
        if (!Array.isArray(list) || !list.length) return jsx("p", { className: "ccs-muted ccs-small", children: emptyText });
        return jsx("ul", { className: "ccs-debrief-orders", children: list.map((o, i) => jsx("li", { children: orderName(o && o.id ? o.id : o) }, `${o && o.id ? o.id : o}-${i}`)) });
    };
    const clinical = caseObj && caseObj.clinicalReview && typeof caseObj.clinicalReview === "object" ? caseObj.clinicalReview : null;
    const reading = Array.isArray(caseObj?.furtherReading) ? caseObj.furtherReading.filter(x => x && x.title) : [];
    const log = Array.isArray(state?.log) ? state.log : [];

    const content = jsxs("div", {
        className: "ccs-debrief",
        children: [
            jsxs("div", {
                className: "ccs-debrief-head",
                children: [
                    jsxs("div", {
                        className: "ccs-debrief-hero",
                        children: [
                            jsx("div", { className: `ccs-score-ring ${band}`, children: jsxs("div", { children: [jsx("strong", { children: total }), jsx("span", { children: "score" })] }) }),
                            jsxs("div", {
                                className: "ccs-debrief-title",
                                children: [
                                    jsx("div", { className: "ccs-eyebrow", children: embedded ? "Case debrief" : "Simulation complete" }),
                                    jsx("h2", { children: Array.isArray(caseObj?.pt) ? caseObj.pt[0] : "Case debrief" }),
                                    jsx("div", { className: "ccs-debrief-badges", children: [
                                        jsx("span", { className: "ccs-mode-tag", children: attemptLabel }),
                                        jsx("span", { className: "ccs-pill", children: `Base ${Math.round(Number(sc.base) || 0)}%` }),
                                        jsx("span", { className: "ccs-pill", children: `Penalty −${Math.max(0, Number(sc.penalty) || 0)}` })
                                    ] })
                                ]
                            })
                        ]
                    }),
                    !embedded && typeof onClose === "function" ? jsx("button", { type: "button", className: "ccs-btn ccs-btn-subtle", onClick: onClose, children: "Back to case list" }) : null
                ]
            }),
            jsxs("div", {
                className: "ccs-debrief-card",
                children: [
                    jsx("h3", { children: "Diagnosis" }),
                    jsx("p", { children: jsx("strong", { children: expectedDx || "—" }) }),
                    jsx("p", {
                        className: dxOk ? "ccs-debrief-dx is-ok" : "ccs-debrief-dx is-miss",
                        children: enteredDx
                            ? `${dxOk ? "Your diagnosis matched" : "Your diagnosis did not match"}: “${enteredDx}”`
                            : "No diagnosis was entered."
                    })
                ]
            }),
            priorities.length ? jsxs("div", {
                className: "ccs-debrief-card",
                children: [
                    jsx("h3", { children: "Your next-attempt priorities" }),
                    jsx("ul", {
                        className: "ccs-debrief-list",
                        children: priorities.map((item, i) => jsxs("li", {
                            children: [
                                jsx("strong", { children: item.label || item }),
                                item.grp ? jsx("span", { className: "ccs-muted ccs-small", children: ` · ${item.grp}` }) : null,
                                jsx("span", { className: "ccs-muted ccs-small", children: ` · ${(Number(item.got) || 0)}/${(Number(item.w) || 0)} pts` })
                            ]
                        }, i))
                    })
                ]
            }) : null,
            jsxs("div", {
                className: "ccs-debrief-grid",
                children: groupOrder.map(grp => jsxs("div", {
                    className: "ccs-debrief-card",
                    children: [
                        jsx("h3", { children: grp }),
                        jsx("ul", {
                            className: "ccs-debrief-list",
                            children: grouped.get(grp).map((item, i) => jsxs("li", {
                                className: `ccs-debrief-item ${statusClass(item.st)}`,
                                children: [
                                    jsx("span", { className: "ccs-debrief-item-label", children: item.label || "" }),
                                    jsx("span", { className: `ccs-status-chip ${statusClass(item.st)}`, children: statusLabel(item.st) }),
                                    jsx("span", { className: "ccs-muted ccs-small", children: `${Number(item.got) || 0}/${Number(item.w) || 0}` })
                                ]
                            }, i))
                        })
                    ]
                }, grp))
            }),
            penalties.length ? jsxs("div", {
                className: "ccs-debrief-card ccs-debrief-penalties",
                children: [
                    jsx("h3", { children: "Penalties" }),
                    jsx("ul", {
                        className: "ccs-debrief-list",
                        children: penalties.map((p, i) => jsxs("li", {
                            children: [
                                jsx("span", { children: Array.isArray(p) ? p[0] : String(p) }),
                                jsx("strong", { children: `−${Math.max(0, Number(Array.isArray(p) ? p[1] : 0) || 0)}` })
                            ]
                        }, i))
                    })
                ]
            }) : null,
            response ? jsxs("div", {
                className: "ccs-debrief-card",
                children: [
                    jsx("h3", { children: "Response pathway" }),
                    jsx("p", { className: "ccs-muted", children: response.explanation || "" }),
                    Array.isArray(response.requirements) && response.requirements.length ? jsx("ul", {
                        className: "ccs-debrief-list",
                        children: response.requirements.map((req, i) => jsxs("li", {
                            children: [
                                jsx("span", { children: req.label || "" }),
                                jsx("span", { className: `ccs-status-chip ${req.status === "completed" ? "is-done" : "is-missed"}`, children: req.status || "not ordered" })
                            ]
                        }, i))
                    }) : null
                ]
            }) : null,
            jsxs("div", {
                className: "ccs-debrief-grid",
                children: [
                    jsxs("div", {
                        className: "ccs-debrief-card",
                        children: [
                            jsx("h3", { children: "Close the loop" }),
                            jsxs("div", {
                                className: "ccs-debrief-kv",
                                children: [
                                    jsx("h4", { children: "Unread results" }),
                                    orderList(rv.unread, "No unread results."),
                                    jsx("h4", { children: "Pending orders" }),
                                    orderList(rv.pending, "No pending orders."),
                                    jsx("h4", { children: "Unavailable / not modeled" }),
                                    orderList(rv.unavailable, "No unavailable orders."),
                                    jsx("h4", { children: "Active continuous treatments" }),
                                    orderList(rv.active, "No active continuous treatments.")
                                ]
                            })
                        ]
                    }),
                    jsxs("div", {
                        className: "ccs-debrief-card",
                        children: [
                            jsx("h3", { children: "What happened to your patient" }),
                            updates.length
                                ? jsx("ul", {
                                    className: "ccs-debrief-list",
                                    children: updates.map((u, i) => jsxs("li", {
                                        children: [
                                            jsx("span", { className: "ccs-note-time", children: engine ? engine.clock(state || { c: caseObj, t: 0 }, u.t) : "" }),
                                            jsx("span", { children: u.m || "" })
                                        ]
                                    }, i))
                                })
                                : jsx("p", { className: "ccs-muted ccs-small", children: "No modeled patient updates occurred." })
                        ]
                    })
                ]
            }),
            caseObj?.tp || clinical ? jsxs("div", {
                className: "ccs-debrief-card",
                children: [
                    jsx("h3", { children: "Teaching points" }),
                    caseObj?.tp ? jsx("p", { children: caseObj.tp }) : null,
                    clinical?.reasoning ? jsxs("p", { children: [jsx("strong", { children: "Reasoning: " }), clinical.reasoning] }) : null,
                    clinical?.differential ? jsxs("p", { children: [jsx("strong", { children: "Differential: " }), clinical.differential] }) : null,
                    clinical?.endpoint ? jsxs("p", { children: [jsx("strong", { children: "Endpoint: " }), clinical.endpoint] }) : null,
                    reading.length ? jsxs("div", {
                        className: "ccs-debrief-reading",
                        children: [
                            jsx("h4", { children: "Further reading" }),
                            jsx("ul", { children: reading.map((r, i) => jsx("li", { children: jsx("a", { href: r.url || "#", target: "_blank", rel: "noreferrer", children: r.title }) }, i)) })
                        ]
                    }) : null
                ]
            }) : null,
            log.length ? jsxs("details", {
                className: "ccs-debrief-card ccs-debrief-timeline",
                children: [
                    jsx("summary", { children: `Timeline (${log.length} entries)` }),
                    jsx("div", {
                        className: "ccs-table-wrap",
                        children: jsxs("table", {
                            className: "ccs-table",
                            children: [
                                jsx("thead", { children: jsx("tr", { children: ["Time", "Kind", "Detail"].map(h => jsx("th", { children: h }, h)) }) }),
                                jsx("tbody", {
                                    children: log.map((l, i) => jsxs("tr", {
                                        children: [
                                            jsx("td", { children: engine ? engine.clock(state || { c: caseObj, t: 0 }, l.t) : "" }),
                                            jsx("td", { children: LOG_KIND_LABELS[l.k] || l.k || "Note" }),
                                            jsx("td", { children: jsx(FormattedText, { text: l.m || "" }) })
                                        ]
                                    }, i))
                                })
                            ]
                        })
                    })
                ]
            }) : null,
            !embedded ? jsxs("div", {
                className: "ccs-debrief-actions",
                children: [
                    typeof onRetry === "function" ? jsx("button", { type: "button", className: "ccs-btn", onClick: onRetry, children: "Retry case" }) : null,
                    typeof onNext === "function" ? jsx("button", { type: "button", className: "ccs-btn ccs-btn-primary", onClick: onNext, children: "Next case" }) : null,
                    typeof onClose === "function" ? jsx("button", { type: "button", className: "ccs-btn", onClick: onClose, children: "Case list" }) : null
                ]
            }) : null
        ]
    });
    return embedded ? content : jsx("div", { className: "ccs-root ccs-root-session", children: jsx("div", { className: "ccs-session-shell", children: content }) });
}

function activeCasesFinishLabel(run) {
    if (!run) return "";
    const index = Number(run.index) || 0;
    const ids = Array.isArray(run.ids) ? run.ids : [];
    return `Case ${Math.min(ids.length, index + 1)} of ${ids.length}`;
}

function CaseWorkspace({
    engine,
    caseObj,
    restoreSnapshot = null,
    durationMinutes: durationProp,
    learningMode: modeProp,
    isExamRun = false,
    examIndex = 0,
    examTotal = 0,
    onSaveActive,
    onClearActive,
    onFinish,
    onExitPractice,
    onExitExamToDashboard
}) {
    const snapshot = restoreSnapshot && typeof restoreSnapshot === "object" ? restoreSnapshot : null;
    const durationMinutes = Number(snapshot ? snapshot.durationMinutes : durationProp) || 0;
    const learningMode = (snapshot && snapshot.learningMode === "exam") || modeProp === "exam" ? "exam" : "practice";

    const stateRef = React.useRef(null);
    const initRef = React.useRef(false);
    if (!initRef.current) {
        const now = Date.now();
        const startedAt = snapshot && snapshot.stateJson ? (() => {
            try { return JSON.parse(snapshot.stateJson).startedAt || now; } catch (_) { return now; }
        })() : now;
        const fresh = engine.start(caseObj, { durationMinutes, learningMode, now: snapshot ? startedAt : now });
        if (snapshot && snapshot.stateJson) {
            try {
                const parsed = JSON.parse(snapshot.stateJson);
                if (parsed && typeof parsed === "object") {
                    Object.assign(fresh, parsed);
                    fresh.c = caseObj;
                    if (durationMinutes > 0) {
                        const remainSec = Math.max(0, Number(snapshot.realRemainingSec) || 0);
                        fresh.realDeadline = now + remainSec * 1000;
                        fresh.startedAt = now - Math.max(0, durationMinutes * 60000 - remainSec * 1000);
                        if (fresh.phase === "final") fresh.finalDeadline = fresh.realDeadline;
                    }
                    if (fresh.phase === "final") {
                        const finalRemainingSec = Math.max(0, Number(snapshot.finalRemainingSec) || 0);
                        if (finalRemainingSec > 0) {
                            fresh.finalDeadline = now + finalRemainingSec * 1000;
                        } else if (typeof engine.ensureFinalDeadline === "function") {
                            engine.ensureFinalDeadline(fresh, now);
                        }
                    }
                }
            } catch (err) {
                logger.warn("CCS: could not restore active snapshot state", err, "CCS");
            }
        }
        stateRef.current = fresh;
        initRef.current = true;
    }

    const [tick, setTick] = React.useState(0);
    const rerender = React.useCallback(() => setTick(t => t + 1), []);
    const [nowMs, setNowMs] = React.useState(Date.now());
    const [panel, setPanel] = React.useState("chart");
    const [chartTab, setChartTab] = React.useState("order");
    const [dxInput, setDxInput] = React.useState(stateRef.current.dx || "");
    const [peOpen, setPeOpen] = React.useState(false);
    const [orderInputOpen, setOrderInputOpen] = React.useState(false);
    const [orderText, setOrderText] = React.useState("");
    const [flow, setFlow] = React.useState(null);
    const [cancelTarget, setCancelTarget] = React.useState(null);
    const [reevalOpen, setReevalOpen] = React.useState(false);
    const [locOpen, setLocOpen] = React.useState(false);
    const [resultModal, setResultModal] = React.useState(null);
    const [backOpen, setBackOpen] = React.useState(false);
    const [endOpen, setEndOpen] = React.useState(false);
    const [switchPracticeOpen, setSwitchPracticeOpen] = React.useState(false);
    const [orderError, setOrderError] = React.useState("");
    const [pendingSwitchExam, setPendingSwitchExam] = React.useState(false);
    const [intakeDone, setIntakeDone] = React.useState(!!snapshot);
    const intakeActiveRef = React.useRef(!snapshot);

    // Dialogs are separate booleans; opening one top-level dialog closes
    // the others so at most one backdrop is ever stacked. flow/resultModal
    // are only opened after their parent dialog has already closed
    // (submitOrderInput / applyReevaluate / applyMove), so they are not
    // routed through this helper with a "keep" of their own here.
    const closeOtherDialogs = keep => {
        if (keep !== "pe") setPeOpen(false);
        if (keep !== "orderInput") setOrderInputOpen(false);
        if (keep !== "reeval") setReevalOpen(false);
        if (keep !== "loc") setLocOpen(false);
        if (keep !== "back") setBackOpen(false);
        if (keep !== "end") setEndOpen(false);
        if (keep !== "switch") setSwitchPracticeOpen(false);
        if (keep !== "cancel") setCancelTarget(null);
        if (keep !== "flow") setFlow(null);
        if (keep !== "result") setResultModal(null);
    };

    const finishedRef = React.useRef(false);
    const saveTimerRef = React.useRef(null);
    const warnedSaveRef = React.useRef(false);
    const callbacksRef = React.useRef({});
    callbacksRef.current = { onSaveActive, onClearActive, onFinish, onExitPractice, onExitExamToDashboard };

    const saveSnapshotNow = React.useCallback(() => {
        const st = stateRef.current;
        if (!st || finishedRef.current || intakeActiveRef.current) return;
        if (saveTimerRef.current) {
            clearTimeout(saveTimerRef.current);
            saveTimerRef.current = null;
        }
        // Do not persist answer/scoring fields (dx, r, k, ev, ...) in the
        // resumable snapshot; restore reattaches the full case object anyway.
        const snapshotState = st && typeof st === "object"
            ? { ...st, c: st.c && typeof st.c === "object" ? { id: st.c.id } : st.c }
            : st;
        const nowSnap = Date.now();
        const timed = Boolean(st.durationMinutes || durationMinutes);
        const snap = {
            caseId: caseObj.id,
            stateJson: JSON.stringify(snapshotState),
            durationMinutes: st.durationMinutes || durationMinutes || 0,
            learningMode: st.learningMode === "exam" ? "exam" : "practice",
            realRemainingSec: timed ? engine.remainingSeconds(st, nowSnap) : 0,
            finalRemainingSec: st.phase === "final" && timed
                ? Math.max(0, Math.round(((st.finalDeadline || st.realDeadline || nowSnap) - nowSnap) / 1000))
                : 0,
            savedAt: nowSnap
        };
        const fn = callbacksRef.current.onSaveActive;
        if (typeof fn === "function") {
            const ok = fn(snap);
            if (ok === false && !warnedSaveRef.current) {
                warnedSaveRef.current = true;
                toastApi.warning("Could not save the active case snapshot. You can continue in memory, but Quick Resume may be unavailable.");
            }
        }
    }, [caseObj, durationMinutes, engine]);

    const scheduleSave = React.useCallback(() => {
        if (finishedRef.current) return;
        if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
        saveTimerRef.current = setTimeout(() => {
            saveTimerRef.current = null;
            saveSnapshotNow();
        }, 250);
    }, [saveSnapshotNow]);

    const commit = React.useCallback(() => {
        rerender();
        scheduleSave();
    }, [rerender, scheduleSave]);

    const completeCase = React.useCallback((score, dx, viaTimer) => {
        if (finishedRef.current) return;
        finishedRef.current = true;
        if (saveTimerRef.current) {
            clearTimeout(saveTimerRef.current);
            saveTimerRef.current = null;
        }
        const st = stateRef.current;
        let review = null;
        try { review = engine.review(st); } catch (err) { logger.warn("CCS: review failed after finish", err, "CCS"); }
        const fn = callbacksRef.current.onClearActive;
        if (typeof fn === "function") fn();
        const finish = callbacksRef.current.onFinish;
        if (typeof finish === "function") {
            finish({
                score,
                state: st,
                dx,
                review,
                engine,
                viaTimer: !!viaTimer,
                hints: Math.max(0, Number(st && st.hints) || 0),
                dxOk: !!(score && score.dxOk),
                learningMode: st && st.learningMode === "exam" ? "exam" : "practice",
                system: (st && st.c && (st.c.sys || st.c.system)) || ""
            });
        }
    }, [engine]);

    React.useEffect(() => {
        if (!snapshot && !intakeActiveRef.current) scheduleSave();
        return () => {
            if (saveTimerRef.current) {
                clearTimeout(saveTimerRef.current);
                saveTimerRef.current = null;
            }
            if (!finishedRef.current && stateRef.current) saveSnapshotNow();
        };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    React.useEffect(() => {
        const flush = () => {
            if (!finishedRef.current && stateRef.current) saveSnapshotNow();
        };
        const onVisibility = () => {
            if (typeof document !== "undefined" && document.visibilityState === "hidden") flush();
        };
        if (typeof document !== "undefined") document.addEventListener("visibilitychange", onVisibility);
        if (typeof window !== "undefined") window.addEventListener("pagehide", flush);
        return () => {
            if (typeof document !== "undefined") document.removeEventListener("visibilitychange", onVisibility);
            if (typeof window !== "undefined") window.removeEventListener("pagehide", flush);
        };
    }, [saveSnapshotNow]);

    React.useEffect(() => {
        const id = setInterval(() => {
            const st = stateRef.current;
            const now = Date.now();
            setNowMs(now);
            if (!st || finishedRef.current || intakeActiveRef.current) return;
            if (!st.durationMinutes) return;
            let changed = false;
            if (st.phase === "run" && engine.remainingSeconds(st, now) <= 120) {
                if (engine.enterFinalPhase(st, now)) changed = true;
            }
            if (st.phase === "final" && engine.remainingSeconds(st, now) <= 0) {
                const score = engine.expireFinalPhase(st, now);
                if (score) {
                    completeCase(score, st.dx || "", true);
                    return;
                }
            }
            if (changed) {
                rerender();
                scheduleSave();
            }
        }, 250);
        return () => clearInterval(id);
    }, [completeCase, engine, rerender, scheduleSave]);

    const st = stateRef.current;
    const phase = st.phase;
    const remainingSec = st.durationMinutes ? engine.remainingSeconds(st, nowMs) : 0;
    const unreadCount = unreadResults(engine, st).length;
    const pendingCount = pendingOrders(st).length;
    const clockText = engine.clock(st);
    const ending = phase !== "run";
    const finalEnded = phase === "done";
    const peDoneCount = Object.keys(st.pe || {}).length;

    React.useEffect(() => {
        const state = stateRef.current;
        if (!state || state.phase === "done" || finishedRef.current) return;
        if (panel !== "chart") return;
        if (!["lab", "imaging", "other"].includes(chartTab)) return;
        const visible = resultsFor(engine, state, chartTab).filter(rec => !rec.seen);
        if (!visible.length) return;
        visible.forEach(rec => {
            rec.seen = true;
            if (rec.seenAt == null) rec.seenAt = state.t;
        });
        rerender();
        scheduleSave();
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [chartTab, panel, tick]);

    const enterPanel = (nextPanel, tab) => {
        if (nextPanel === "pe") {
            closeOtherDialogs("pe");
            setPeOpen(true);
            return;
        }
        if (nextPanel === "chart") {
            setPanel("chart");
            if (tab) setChartTab(tab);
            return;
        }
        if (nextPanel === "clock") {
            closeOtherDialogs("reeval");
            setReevalOpen(true);
            return;
        }
        if (nextPanel === "loc") {
            closeOtherDialogs("loc");
            setLocOpen(true);
        }
    };

    const applyPE = ({ systems, ihx }) => {
        const state = stateRef.current;
        const before = state.log.length;
        const clockBefore = engine.clock(state);
        if (ihx) {
            if (state.phase === "run") engine.intervalHx(state);
        }
        if (systems.length) {
            if (state.phase === "run") engine.exam(state, systems);
        }
        const entries = state.log.slice(before).filter(l => l.k === "exam" || l.k === "hx").map(l => l.m);
        rerender();
        scheduleSave();
        return { entries, clockBefore };
    };

    const startFlow = React.useCallback((queue, broaden = 0, sourceLine = null) => {
        const state = stateRef.current;
        if (!queue || !queue.length) {
            setFlow(null);
            return;
        }
        const line = sourceLine != null ? sourceLine : queue[0];
        const rest = queue.slice(1);
        let matches = [];
        try {
            matches = engine.searchOrders(line, state.loc) || [];
        } catch (_) { matches = []; }
        if (broaden > 0 && (matches.length < 2) && line.length >= 3) {
            const tokens = line.split(/\s+/).filter(Boolean);
            const altQueries = [];
            if (tokens.length > 1) altQueries.push(tokens[0]);
            if (line.length > 4) altQueries.push(line.slice(0, Math.max(3, line.length - 2)));
            if (line.length > 3) altQueries.push(line.slice(0, 3));
            const seen = new Set(matches.map(o => o.id));
            altQueries.forEach(q => {
                try {
                    (engine.searchOrders(q, state.loc) || []).forEach(o => {
                        if (!seen.has(o.id)) {
                            seen.add(o.id);
                            matches.push(o);
                        }
                    });
                } catch (_) {}
            });
        }
        const previousSelection = broaden > 0 && flow && flow.selectedId && matches.some(o => o.id === flow.selectedId) ? flow.selectedId : null;
        setFlow({
            stage: "verify",
            queue: rest,
            line,
            matches,
            selectedId: previousSelection,
            broaden,
            error: "",
            route: "",
            administration: ""
        });
    }, [engine, flow]);

    const placeOrder = (id, opts, restQueue) => {
        const state = stateRef.current;
        const result = engine.order(state, id, opts || {});
        if (result && result.err) {
            setFlow(prev => prev ? Object.assign({}, prev, { error: result.err }) : prev);
            toastApi.error(result.err);
            return;
        }
        const name = (engine.O[id] && engine.O[id].n) || id;
        toastApi.success(`Ordered: ${name}`);
        commit();
        setFlow(null);
        setOrderError("");
        if (restQueue && restQueue.length) {
            setTimeout(() => {
                const queue = restQueue.slice();
                const nextLine = queue.shift();
                setFlow({
                    stage: "verify",
                    queue,
                    line: nextLine,
                    matches: (() => {
                        try { return engine.searchOrders(nextLine, stateRef.current.loc) || []; } catch (_) { return []; }
                    })(),
                    selectedId: null,
                    broaden: 0,
                    error: "",
                    route: "",
                    administration: ""
                });
            }, 0);
        }
    };

    const submitOrderInput = () => {
        const lines = String(orderText || "")
            .split(/[\n,;]+/)
            .map(x => x.trim())
            .filter(x => x.length >= 3);
        if (!lines.length) {
            setOrderError("Type at least 3 characters per order.");
            toastApi.error("Type at least 3 characters per order.");
            return;
        }
        setOrderError("");
        setOrderInputOpen(false);
        setOrderText("");
        const queue = lines.slice();
        const first = queue.shift();
        const state = stateRef.current;
        setFlow({
            stage: "verify",
            queue,
            line: first,
            matches: (() => {
                try { return engine.searchOrders(first, state.loc) || []; } catch (_) { return []; }
            })(),
            selectedId: null,
            broaden: 0,
            error: "",
            route: "",
            administration: ""
        });
    };

    const verifySelect = id => {
        setFlow(prev => prev ? Object.assign({}, prev, { selectedId: id, error: "" }) : prev);
    };

    const verifyConfirm = () => {
        if (!flow) return;
        const id = flow.selectedId;
        if (!id) {
            setFlow(prev => Object.assign({}, prev, { error: "Select one of the candidate orders." }));
            return;
        }
        const state = stateRef.current;
        const why = engine.canOrder(state, id);
        if (why) {
            setFlow(prev => Object.assign({}, prev, { error: why }));
            toastApi.error(why);
            return;
        }
        const profile = engine.administrationProfile(id);
        if (profile) {
            setFlow(prev => Object.assign({}, prev, {
                stage: "qualify",
                error: "",
                route: "",
                administration: "",
                profile
            }));
            return;
        }
        placeOrder(id, {}, flow.queue);
    };

    const verifyCancel = () => {
        if (!flow) return;
        const rest = flow.queue || [];
        setFlow(null);
        if (rest.length) {
            const queue = rest.slice();
            const line = queue.shift();
            const state = stateRef.current;
            setFlow({
                stage: "verify",
                queue,
                line,
                matches: (() => {
                    try { return engine.searchOrders(line, state.loc) || []; } catch (_) { return []; }
                })(),
                selectedId: null,
                broaden: 0,
                error: "",
                route: "",
                administration: ""
            });
        }
    };

    const verifyBroaden = () => {
        if (!flow) return;
        const nextLevel = (flow.broaden || 0) + 1;
        if (nextLevel > 3) {
            setFlow(prev => Object.assign({}, prev, { error: "No broader matches found. Try a different order name or acronym." }));
            return;
        }
        startFlow([flow.line, ...(flow.queue || [])], nextLevel, flow.line);
    };

    const qualifyConfirm = () => {
        if (!flow) return;
        const profile = flow.profile || engine.administrationProfile(flow.selectedId);
        if (!flow.route || !flow.administration) {
            setFlow(prev => Object.assign({}, prev, { error: "Choose a route and administration type." }));
            return;
        }
        if (profile && profile.fluid && flow.administration !== "continuous") {
            setFlow(prev => Object.assign({}, prev, { error: "IV fluids use continuous administration in this CCS-style workflow." }));
            return;
        }
        const state = stateRef.current;
        if (flow.route === "IV" && (state.loc === "home" || state.loc === "office")) {
            setFlow(prev => Object.assign({}, prev, { error: "Move the patient to a hospital setting for IV treatment." }));
            return;
        }
        placeOrder(flow.selectedId, { route: flow.route, administration: flow.administration }, flow.queue);
    };

    const confirmCancel = () => {
        if (cancelTarget == null) return;
        const state = stateRef.current;
        const rec = typeof cancelTarget === "number" ? state.orders[cancelTarget] : cancelTarget.rec;
        const index = typeof cancelTarget === "number" ? cancelTarget : state.orders.indexOf(rec);
        if (!rec || index < 0) {
            setCancelTarget(null);
            return;
        }
        engine.cancel(state, index);
        setCancelTarget(null);
        commit();
    };

    const applyReevaluate = ({ mode, delta }) => {
        const state = stateRef.current;
        const before = state.log.length;
        const beforeT = state.t;
        let needNoMove = false;
        if (mode === "next") {
            engine.advanceToNextResult(state);
        } else if (mode === "need") {
            if (typeof engine.advanceAsNeeded === "function") {
                engine.advanceAsNeeded(state);
            } else if (Number.isFinite(state.c && state.c.end)) {
                engine.advance(state, Math.max(0, state.c.end - state.t));
            } else {
                engine.advanceToNextResult(state);
            }
            if (state.t === beforeT) needNoMove = true;
        } else {
            engine.advance(state, delta);
        }
        const entries = state.log.slice(before)
            .filter(l => l.k === "result" || l.k === "crit" || l.k === "update")
            .map(l => `${engine.clock(state, l.t)} — ${l.m}`);
        setReevalOpen(false);
        rerender();
        scheduleSave();
        if (state.interrupt) {
            setPanel("chart");
            setChartTab("lab");
        }
        if (entries.length) {
            setResultModal({
                title: "New Results & Updates",
                entries
            });
        } else if (needNoMove) {
            toastApi.info("No further modeled results — use End Case when ready");
        } else {
            toastApi.info(`Clock advanced to ${engine.clock(state)}.`);
        }
    };

    const applyMove = target => {
        const state = stateRef.current;
        const res = engine.move(state, target);
        if (res && res.err) return res;
        commit();
        setResultModal(null);
        if (state.interrupt) {
            setPanel("chart");
            setChartTab("lab");
        }
        toastApi.success(`Moved to ${engine.LOCATIONS[target] || target}`);
        return { ok: true };
    };

    const dismissInterrupt = () => {
        const state = stateRef.current;
        state.interrupt = null;
        commit();
    };

    const submitFinal = () => {
        if (finishedRef.current) return;
        const state = stateRef.current;
        if (state.phase === "done") return;
        const score = engine.finish(state, String(dxInput || "").trim());
        completeCase(score, state.dx || "", false);
    };

    const requestBack = () => {
        if (finalEnded) return;
        closeOtherDialogs("back");
        setBackOpen(true);
    };

    const leavePracticeNow = () => {
        finishedRef.current = true;
        if (saveTimerRef.current) {
            clearTimeout(saveTimerRef.current);
            saveTimerRef.current = null;
        }
        const clear = callbacksRef.current.onClearActive;
        if (typeof clear === "function") clear();
        const exit = callbacksRef.current.onExitPractice;
        if (typeof exit === "function") exit();
    };

    const leaveExamToDashboard = () => {
        saveSnapshotNow();
        finishedRef.current = true;
        if (saveTimerRef.current) {
            clearTimeout(saveTimerRef.current);
            saveTimerRef.current = null;
        }
        setBackOpen(false);
        const exit = callbacksRef.current.onExitExamToDashboard;
        if (typeof exit === "function") exit();
    };

    const restartCurrentCase = () => {
        const state = stateRef.current;
        const now = Date.now();
        const fresh = engine.start(caseObj, {
            durationMinutes: state.durationMinutes || durationMinutes || 0,
            learningMode: state.learningMode === "exam" ? "exam" : "practice",
            now
        });
        stateRef.current = fresh;
        setDxInput("");
        setFlow(null);
        setPeOpen(false);
        setReevalOpen(false);
        setLocOpen(false);
        setResultModal(null);
        setBackOpen(false);
        setEndOpen(false);
        setSwitchPracticeOpen(false);
        setPendingSwitchExam(false);
        setOrderInputOpen(false);
        setOrderError("");
        setCancelTarget(null);
        setPanel("chart");
        setChartTab("order");
        // Restart returns to intake: the timer and snapshot saving already
        // gate on intakeActiveRef, and finishIntake rebuilds a fresh timed
        // state once the learner closes the intake modals again.
        intakeActiveRef.current = true;
        setIntakeDone(false);
        rerender();
        scheduleSave();
        toastApi.info("Current case restarted from the beginning.");
    };

    const requestEnd = () => {
        if (phase !== "run") return;
        closeOtherDialogs("end");
        setEndOpen(true);
    };

    const confirmEnd = () => {
        const state = stateRef.current;
        engine.endNow(state, Date.now());
        setEndOpen(false);
        commit();
    };

    const finishIntake = React.useCallback(() => {
        // The real-time countdown begins when the learner closes the intake
        // modals, not while they are reading the vignette and initial data.
        const state = stateRef.current;
        const now = Date.now();
        const fresh = engine.start(caseObj, {
            durationMinutes,
            learningMode: state && state.learningMode === "exam" ? "exam" : learningMode,
            now
        });
        stateRef.current = fresh;
        intakeActiveRef.current = false;
        setIntakeDone(true);
        setDxInput("");
        rerender();
        scheduleSave();
    }, [caseObj, durationMinutes, engine, learningMode, rerender, scheduleSave]);

    const hintText = (() => {
        if (!st.hintOpen || st.learningMode === "exam") return "";
        const level = Math.max(1, Math.min(3, Number(st.hints) || 0));
        if (Array.isArray(caseObj.hintSteps) && caseObj.hintSteps[level - 1]) return String(caseObj.hintSteps[level - 1]);
        if (level === 1) return "Start with acuity and setting. Review the history and focused examination, identify immediate threats, then choose tests that change management and reassess.";
        if (level === 2) {
            const items = Array.isArray(caseObj.k) ? caseObj.k.slice(0, 5) : [];
            const labels = items.map(k => (Array.isArray(k) && k[3]) || (Array.isArray(k) && k[0] ? (engine.names ? engine.names(k[0]) : k[0]) : "")).filter(Boolean);
            return labels.length ? `Case-specific priorities: ${labels.join("; ")}.` : "Focus on immediate stabilization, diagnostic confirmation, and treatment of the leading diagnosis.";
        }
        return `Diagnosis and approach: ${caseObj.dx || ""}. ${caseObj.tp || ""}`;
    })();

    const askHint = () => {
        const state = stateRef.current;
        if (isExamRun) return;
        if (state.learningMode === "exam") {
            closeOtherDialogs("switch");
            setPendingSwitchExam(true);
            setSwitchPracticeOpen(true);
            return;
        }
        state.hints = Math.min(3, (Number(state.hints) || 0) + 1);
        state.hintOpen = true;
        state.log.push({ t: state.t, k: "help", m: `Learning hint level ${state.hints} requested (practice only; this attempt is marked assisted).` });
        rerender();
        scheduleSave();
    };

    const switchToPracticeAndHint = () => {
        const state = stateRef.current;
        state.learningMode = "practice";
        setSwitchPracticeOpen(false);
        setPendingSwitchExam(false);
        state.hints = Math.min(3, (Number(state.hints) || 0) + 1);
        state.hintOpen = true;
        state.log.push({ t: state.t, k: "help", m: `Learning mode selected; hint level ${state.hints} requested (this attempt is marked assisted).` });
        rerender();
        scheduleSave();
    };

    const hideHint = () => {
        const state = stateRef.current;
        state.hintOpen = false;
        commit();
    };

    const visibleResults = chartTab === "lab" || chartTab === "imaging" || chartTab === "other"
        ? resultsFor(engine, st, chartTab)
        : [];

    const renderChart = () => {
        const tabButtons = jsx("div", {
            className: "ccs-chart-tabs",
            role: "tablist",
            "aria-label": "Chart sections",
            children: CTABS.map(([id, label]) => {
                const badge = id === "lab" || id === "imaging" || id === "other"
                    ? resultsFor(engine, st, id).filter(o => !o.seen).length
                    : 0;
                return jsxs("button", {
                    type: "button",
                    role: "tab",
                    id: `ccs-tab-${id}`,
                    "aria-selected": chartTab === id ? "true" : "false",
                    "aria-controls": `ccs-tabpanel-${id}`,
                    className: `ccs-chart-tab${chartTab === id ? " ccs-on" : ""}`,
                    onClick: () => setChartTab(id),
                    children: [
                        jsx("span", { children: label }),
                        badge ? jsx("span", { className: "ccs-tab-badge", "aria-label": `${badge} unread` , children: badge }) : null
                    ]
                }, id);
            })
        });

        let panelBody;
        if (chartTab === "order") {
            panelBody = jsxs("div", {
                className: "ccs-chart-panel",
                children: [
                    jsx("h3", { children: "Order Sheet" }),
                    jsx("div", {
                        className: "ccs-table-wrap",
                        children: jsxs("table", {
                            className: "ccs-table",
                            children: [
                                jsx("thead", { children: jsx("tr", { children: ["Order", "Route", "Frequency", "Order Time", "Report Time", ""].map((h, i) => jsx("th", { children: h }, i)) }) }),
                                jsx("tbody", {
                                    children: st.orders.length ? st.orders.map((o, index) => {
                                        const O = engine.O[o.id] || { n: o.id, c: "" };
                                        const freq = o.administration === "continuous" ? "Continuous" : o.administration === "once" ? "Once" : "";
                                        let report = "";
                                        if (o.x) report = "Cancelled";
                                        else if (o.stoppedAt != null) report = "Discontinued";
                                        else if (/[LIPC]/.test(O.c || "") || (st.c && hasCaseResultFor(engine, st.c.r, o.id))) report = o.text ? `${engine.clock(st, o.ready)} ✔` : "Pending";
                                        const cancelable = canCancelOrStop(engine, st, o);
                                        return jsxs("tr", {
                                            className: `${o.x || o.stoppedAt != null ? "ccs-dim" : ""}${cancelable ? " ccs-cancelable" : ""}`,
                                            children: [
                                                jsx("td", { children: O.n || o.id }),
                                                jsx("td", { children: o.route || "" }),
                                                jsx("td", { children: freq }),
                                                jsx("td", { children: engine.clock(st, o.at) }),
                                                jsx("td", { children: report }),
                                                jsx("td", {
                                                    className: "ccs-row-action",
                                                    children: cancelable ? jsx("button", {
                                                        type: "button",
                                                        className: "ccs-link-btn ccs-danger-link",
                                                        onClick: () => { closeOtherDialogs("cancel"); setCancelTarget(index); },
                                                        children: o.text ? "Discontinue" : "Cancel"
                                                    }) : null
                                                })
                                            ]
                                        }, `${o.id}-${index}`);
                                    }) : jsx("tr", { children: jsx("td", { colSpan: 6, className: "ccs-empty-cell", children: "No orders yet." }) })
                                })
                            ]
                        })
                    }),
                    jsxs("div", {
                        className: "ccs-chart-foot",
                        children: [
                            jsx("button", {
                                type: "button",
                                className: "ccs-btn ccs-btn-primary",
                                onClick: () => { closeOtherDialogs("orderInput"); setOrderError(""); setOrderInputOpen(true); },
                                children: "Order"
                            }),
                            jsx("span", { className: "ccs-muted ccs-small", children: "Order using free-text names or acronyms; one per line. Pending orders can be cancelled and active continuous treatments discontinued." })
                        ]
                    })
                ]
            });
        } else if (chartTab === "notes") {
            panelBody = jsxs("div", {
                className: "ccs-chart-panel",
                children: [
                    jsx("h3", { children: "Progress Notes" }),
                    jsx("div", {
                        className: "ccs-table-wrap",
                        children: jsxs("table", {
                            className: "ccs-table",
                            children: [
                                jsx("thead", { children: jsx("tr", { children: ["Note", "Time", "Details"].map((h, i) => jsx("th", { children: h }, i)) }) }),
                                jsx("tbody", {
                                    children: st.log.map((l, idx) => jsxs("tr", {
                                        children: [
                                            jsx("td", { children: LOG_KIND_LABELS[l.k] || "Note" }),
                                            jsx("td", { children: engine.clock(st, l.t) }),
                                            jsx("td", { children: jsx(FormattedText, { text: l.m }) })
                                        ]
                                    }, idx))
                                })
                            ]
                        })
                    })
                ]
            });
        } else if (chartTab === "vitals") {
            const v = st.v || {};
            const rows = vitalText(v);
            const extra = st.extraV || (st.c && st.c.vx) || "";
            const intakeVitals = normalizeVitals(caseObj.v);
            const intakeRows = vitalText(intakeVitals);
            const intakeExtra = caseObj.vx || "";
            const vitalsHistory = Array.isArray(st.vitalsHistory) ? st.vitalsHistory : [];
            const renderVitalTable = (rowsToShow, extraText) => jsx("div", {
                className: "ccs-vitals-card",
                children: jsxs("table", {
                    className: "ccs-vital-table",
                    children: jsx("tbody", {
                        children: [
                            ...rowsToShow.map(([label, value, unit]) => jsxs("tr", {
                                className: vitalOutOfRange(label, value) ? "ccs-abnormal-row" : "",
                                children: [
                                    jsx("th", { children: label }),
                                    jsx("td", { children: jsxs(React.Fragment, { children: [jsx(VitalValue, { value }), ` ${unit}`] }) })
                                ]
                            }, label)),
                            extraText ? jsx("tr", { children: [jsx("th", { children: "Other" }), jsx("td", { children: jsx(FormattedText, { text: extraText }) })] }) : null
                        ]
                    })
                })
            });
            const trendTable = vitalsHistory.length > 1 ? jsx("div", {
                className: "ccs-vitals-section",
                children: [
                    jsx("h4", { children: "Vitals trend" }),
                    jsx("div", {
                        className: "ccs-table-wrap",
                        children: jsxs("table", {
                            className: "ccs-table",
                            children: [
                                jsx("thead", { children: jsx("tr", { children: ["Time", "T", "HR", "BP", "RR", "SpO2", "Other"].map((h, i) => jsx("th", { children: h }, i)) }) }),
                                jsx("tbody", {
                                    children: vitalsHistory.map((entry, ei) => {
                                        const ev = normalizeVitals(entry && entry.v);
                                        const cells = [
                                            ["T", ev.T],
                                            ["HR", ev.HR],
                                            ["BP", ev.BP],
                                            ["RR", ev.RR],
                                            ["SpO2", ev.SpO2]
                                        ];
                                        const abnormal = cells.some(([key, value]) => vitalOutOfRange(key, value));
                                        return jsxs("tr", {
                                            className: abnormal ? "ccs-abnormal-row" : "",
                                            children: [
                                                jsx("td", { children: engine.clock(st, entry && entry.t) }),
                                                ...cells.map(([key, value]) => jsx("td", { children: jsx(VitalValue, { value: String(value ?? "") }) }, key)),
                                                jsx("td", { children: entry && entry.extraV ? jsx(FormattedText, { text: entry.extraV }) : "" })
                                            ]
                                        }, ei);
                                    })
                                })
                            ]
                        })
                    })
                ]
            }) : null;
            panelBody = jsxs("div", {
                className: "ccs-chart-panel",
                children: [
                    jsxs("h3", { children: ["Vital Signs ", jsx("small", { className: "ccs-muted", children: engine.clock(st) })] }),
                    jsxs("div", {
                        className: "ccs-vitals-section",
                        children: [
                            jsx("h4", { children: "At intake" }),
                            renderVitalTable(intakeRows, intakeExtra)
                        ]
                    }),
                    jsxs("div", {
                        className: "ccs-vitals-section",
                        children: [
                            jsx("h4", { children: "Current" }),
                            renderVitalTable(rows, extra)
                        ]
                    }),
                    trendTable
                ]
            });
        } else if (chartTab === "tx") {
            const txOrders = st.orders.filter(o => {
                const O = engine.O[o.id] || {};
                return /[MNXF]/.test(O.c || "") || o.preexisting;
            });
            panelBody = jsxs("div", {
                className: "ccs-chart-panel",
                children: [
                    jsx("h3", { children: "Treatment Record" }),
                    jsx("div", {
                        className: "ccs-table-wrap",
                        children: jsxs("table", {
                            className: "ccs-table",
                            children: [
                                jsx("thead", { children: jsx("tr", { children: ["Treatment", "Route", "Administration", "Time", "Status", ""].map((h, i) => jsx("th", { children: h }, i)) }) }),
                                jsx("tbody", {
                                    children: txOrders.length ? txOrders.map((o, idx) => {
                                        const O = engine.O[o.id] || { n: o.id };
                                        const status = o.x ? "Cancelled" : o.stoppedAt != null ? "Discontinued" : o.administration === "once" ? "Given once" : "Active";
                                        const index = st.orders.indexOf(o);
                                        const cancelable = canCancelOrStop(engine, st, o);
                                        return jsxs("tr", {
                                            className: o.x || o.stoppedAt != null ? "ccs-dim" : "",
                                            children: [
                                                jsx("td", { children: O.n || o.id }),
                                                jsx("td", { children: o.route || "" }),
                                                jsx("td", { children: o.administration || "" }),
                                                jsx("td", { children: engine.clock(st, o.at) }),
                                                jsx("td", { children: status }),
                                                jsx("td", {
                                                    className: "ccs-row-action",
                                                    children: cancelable ? jsx("button", {
                                                        type: "button",
                                                        className: "ccs-link-btn ccs-danger-link",
                                                        onClick: () => { closeOtherDialogs("cancel"); setCancelTarget(index); },
                                                        children: o.text ? "Discontinue" : "Cancel"
                                                    }) : null
                                                })
                                            ]
                                        }, `${o.id}-${idx}`);
                                    }) : jsx("tr", { children: jsx("td", { colSpan: 6, className: "ccs-empty-cell", children: "No treatments ordered yet." }) })
                                })
                            ]
                        })
                    })
                ]
            });
        } else {
            const heading = chartTab === "lab" ? "Lab Reports" : chartTab === "imaging" ? "Imaging" : "Other Tests";
            const pendingHint = pendingCount ? ` ${pendingCount} pending — advance the clock.` : "";
            panelBody = jsxs("div", {
                className: "ccs-chart-panel ccs-results-panel",
                children: [
                    jsx("h3", { children: heading }),
                    visibleResults.length ? jsx("ul", {
                        className: "ccs-result-list",
                        children: visibleResults.map((o, idx) => {
                            const O = engine.O[o.id] || { n: o.id };
                            const seenTime = o.seen && o.seenAt != null ? engine.clock(st, o.seenAt) : null;
                            return jsxs("li", {
                                className: "ccs-result-item",
                                children: [
                                    jsxs("div", {
                                        className: "ccs-result-head",
                                        children: [
                                            jsx("strong", { children: O.n || o.id }),
                                            jsx("span", { className: "ccs-muted ccs-small", children: `Result time ${engine.clock(st, o.ready)}` }),
                                            o.seen ? jsx("span", { className: "ccs-seen-tag", children: seenTime ? `Seen ${seenTime}` : "Seen" }) : jsx("span", { className: "ccs-unread-tag", children: "New" })
                                        ]
                                    }),
                                    jsx("div", { className: "ccs-result-text", children: jsx(FormattedText, { text: o.text }) })
                                ]
                            }, `${o.id}-${o.ready}-${idx}`);
                        })
                    }) : jsx("p", { className: "ccs-empty-inline", children: `No results yet.${pendingHint}` }),
                    pendingCount && visibleResults.length ? jsx("p", { className: "ccs-muted ccs-small", children: `${pendingCount} pending — advance the clock.` }) : null
                ]
            });
        }
        return jsxs("div", {
            className: "ccs-chart",
            children: [
                tabButtons,
                jsx("div", {
                    className: "ccs-tabpanel",
                    id: `ccs-tabpanel-${chartTab}`,
                    role: "tabpanel",
                    "aria-labelledby": `ccs-tab-${chartTab}`,
                    children: panelBody
                })
            ]
        });
    };

    const header = jsxs("header", {
        className: "ccs-ws-head",
        children: [
            jsx("button", {
                type: "button",
                className: "ccs-btn ccs-btn-subtle",
                onClick: requestBack,
                children: [jsx(ArrowLeftIcon, { size: 15, "aria-hidden": "true" }), " Case Library"]
            }),
            jsxs("div", {
                className: "ccs-ws-title",
                children: [
                    jsx("strong", { children: "Computer-based Case Simulation" }),
                    isExamRun ? jsx("span", { className: "ccs-exam-progress", children: `Case ${Math.min(examTotal, examIndex + 1)} of ${examTotal}` }) : null,
                    jsx("span", { className: `ccs-mode-tag ${st.learningMode === "exam" ? "ccs-mode-exam" : "ccs-mode-practice"}`, children: `${st.learningMode === "exam" ? "Exam mode" : "Practice mode"}${Number(st.hints) > 0 ? " · assisted" : ""}` })
                ]
            }),
            jsxs("div", {
                className: "ccs-timer-group",
                children: [
                    jsxs("div", {
                        className: `ccs-timer-line${remainingSec <= 120 && st.durationMinutes ? " ccs-timer-warn" : ""}`,
                        role: "timer",
                        children: [
                            jsx(ClockIcon, { size: 15, "aria-hidden": "true" }),
                            st.durationMinutes
                                ? jsxs(React.Fragment, {
                                    children: [
                                        jsx("span", { children: `${phase === "final" ? "Final orders" : "Time remaining"}:` }),
                                        jsx("strong", { children: formatClockSeconds(remainingSec) })
                                    ]
                                })
                                : jsx("span", { children: "Untimed practice case" })
                        ]
                    }),
                    jsxs("div", {
                        className: "ccs-clock-line",
                        children: [
                            jsx("span", { className: "ccs-muted ccs-small", children: "Patient clock:" }),
                            jsx("strong", { children: clockText }),
                            jsx("span", { className: "ccs-location-pill", children: engine.LOCATIONS[st.loc] || st.loc })
                        ]
                    })
                ]
            })
        ]
    });

    const nav = jsxs("nav", {
        className: "ccs-action-bar",
        "aria-label": "Case actions",
        children: [
            jsx(CcsIconButton, {
                label: "Interval Hx or PE",
                onClick: () => enterPanel("pe"),
                disabled: ending,
                active: peOpen,
                children: jsx(CheckIcon, { size: 20 })
            }),
            jsx(CcsIconButton, {
                label: "Write Orders or Review Chart",
                onClick: () => enterPanel("chart", chartTab),
                active: panel === "chart",
                badge: unreadCount ? unreadCount : null,
                children: jsx(CheckIcon, { size: 20 })
            }),
            jsx(CcsIconButton, {
                label: "Obtain Results or See Patient Later",
                onClick: () => enterPanel("clock"),
                disabled: ending,
                children: jsx(ClockIcon, { size: 20 })
            }),
            jsx(CcsIconButton, {
                label: "Change Location",
                onClick: () => enterPanel("loc"),
                disabled: ending,
                children: jsx(MapPinIcon, { size: 20 })
            })
        ]
    });

    const interrupt = st.interrupt && typeof st.interrupt === "object" ? st.interrupt : null;

    const body = jsxs("div", {
        className: `ccs-ws-body${panel === "chart" ? " ccs-with-chart" : ""}`,
        children: [
            jsx("div", { className: "ccs-ws-main", children: panel === "chart" ? renderChart() : jsx("div", { className: "ccs-panel-placeholder", children: "Choose an action above to examine the patient, review the chart, advance the clock, or change location." }) }),
            jsx("aside", {
                className: "ccs-ws-side",
                children: [
                    jsxs("div", {
                        className: "ccs-summary-box",
                        children: [
                            jsx("h3", { children: "Patient" }),
                            jsxs("p", {
                                className: "ccs-patient-line",
                                children: [
                                    jsx("strong", { children: Array.isArray(caseObj.pt) ? caseObj.pt[0] : "Patient" }),
                                    Array.isArray(caseObj.pt) ? ` · ${caseObj.pt[1]} y · ${caseObj.pt[2]}` : ""
                                ]
                            }),
                            jsx("p", { className: "ccs-muted ccs-small", children: `Case #${caseObj.rank || ""} · ${caseObj.sys || ""}` }),
                            jsxs("dl", {
                                className: "ccs-mini-stats",
                                children: [
                                    jsx("div", { children: [jsx("dt", { children: "Orders" }), jsx("dd", { children: st.orders.length })] }),
                                    jsx("div", { children: [jsx("dt", { children: "PE done" }), jsx("dd", { children: `${peDoneCount}/${engine.PE_SYSTEMS.length}` })] }),
                                    jsx("div", { children: [jsx("dt", { children: "Unread" }), jsx("dd", { children: unreadCount })] })
                                ]
                            })
                        ]
                    }),
                    !isExamRun ? jsxs("div", {
                        className: "ccs-help-box",
                        children: [
                            jsxs("h3", { children: [jsx(HelpCircleIcon, { size: 15 }), " Practice help"] }),
                            st.learningMode === "exam"
                                ? jsx("p", { className: "ccs-muted ccs-small", children: "Hints are disabled in exam mode. Switch this attempt to practice mode to use optional help; doing so marks the attempt assisted." })
                                : jsx("p", { className: "ccs-muted ccs-small", children: "Optional study hint (levels 1–3). Using any hint marks this attempt as assisted; best scores only use unassisted attempts." }),
                            jsx("button", {
                                type: "button",
                                className: "ccs-btn ccs-btn-small",
                                onClick: askHint,
                                children: st.learningMode === "exam" ? "Switch to Practice to get help" : st.hints ? (st.hints < 3 ? "Next hint" : "Show hint") : "Need help? (practice only)"
                            }),
                            st.hints > 0 ? jsx("p", { className: "ccs-small ccs-muted", children: `Hints used: ${st.hints} · attempt marked assisted` }) : null,
                            hintText ? jsxs("div", {
                                className: "ccs-hint-box",
                                role: "status",
                                children: [
                                    jsx("strong", { children: `Practice hint · level ${st.hints} (not part of the exam)` }),
                                    jsx("p", { children: hintText }),
                                    jsx("button", { type: "button", className: "ccs-link-btn", onClick: hideHint, children: "Hide help" })
                                ]
                            }) : null
                        ]
                    }) : jsx("div", {
                        className: "ccs-help-box ccs-exam-help-note",
                        children: jsx("p", { className: "ccs-muted ccs-small", children: "Exam simulation — no hints, no inter-case debrief. Review all cases at the end." })
                    })
                ]
            })
        ]
    });

    const finalBanner = phase === "final" ? jsxs("section", {
        className: "ccs-final-banner",
        role: "region",
        "aria-label": "Final diagnosis",
        children: [
            jsxs("div", {
                children: [
                    jsx("strong", { children: "The case is ending." }),
                    jsx("p", { children: "Add or cancel final orders, then enter your diagnosis. The simulated clock no longer advances." })
                ]
            }),
            jsxs("div", {
                className: "ccs-final-controls",
                children: [
                    jsx("input", {
                        type: "text",
                        className: "ccs-input",
                        value: dxInput,
                        placeholder: "Final diagnosis (optional learning reflection)…",
                        "aria-label": "Final diagnosis",
                        onChange: e => {
                            const val = e.target.value;
                            setDxInput(val);
                            stateRef.current.dx = val;
                            scheduleSave();
                        }
                    }),
                    jsx("button", {
                        type: "button",
                        className: "ccs-btn ccs-btn-primary",
                        onClick: submitFinal,
                        children: "Submit & score"
                    })
                ]
            })
        ]
    }) : null;

    const interruptBanner = interrupt ? jsxs("div", {
        className: `ccs-update-banner${interrupt.crit ? " ccs-crit" : ""}`,
        role: "alert",
        children: [
            jsxs("div", {
                children: [
                    jsxs("strong", {
                        children: [
                            interrupt.crit ? jsx(AlertTriangleIcon, { size: 16, "aria-hidden": "true" }) : null,
                            interrupt.crit ? " Critical patient update" : " Patient update",
                            ` · ${engine.clock(st, interrupt.t)}`
                        ]
                    }),
                    jsx("div", { className: "ccs-update-text", children: jsx(FormattedText, { text: interrupt.m }) })
                ]
            }),
            jsx("button", { type: "button", className: "ccs-icon-btn", "aria-label": "Dismiss patient update", onClick: dismissInterrupt, children: jsx(XIcon, { size: 16 }) })
        ]
    }) : null;

    const flowModal = flow ? (flow.stage === "verify" ? jsxs(Modal, {
        open: true,
        title: "Order Verification",
        onClose: verifyCancel,
        size: "md",
        footer: jsxs("div", {
            className: "ccs-flow-actions",
            children: [
                jsx("button", { type: "button", className: "ccs-btn", onClick: verifyConfirm, disabled: !flow.selectedId, children: "Confirm Orders" }),
                jsx("button", { type: "button", className: "ccs-btn", onClick: verifyBroaden, children: "Broaden Search" }),
                jsx("button", { type: "button", className: "ccs-btn", onClick: verifyCancel, children: "Cancel" })
            ]
        }),
        children: jsxs("div", {
            className: "ccs-order-flow",
            children: [
                jsx("p", { className: "ccs-order-query", children: flow.line }),
                flow.queue.length ? jsx("p", { className: "ccs-muted ccs-small", children: `${flow.queue.length} more line${flow.queue.length === 1 ? "" : "s"} queued` }) : null,
                flow.error ? jsx("p", { className: "ccs-error-line", role: "alert", children: flow.error }) : null,
                flow.matches && flow.matches.length
                    ? jsx("ul", {
                        className: "ccs-order-candidates",
                        role: "listbox",
                        "aria-label": "Order matches",
                        children: flow.matches.map(o => jsxs("li", {
                            children: jsxs("button", {
                                type: "button",
                                role: "option",
                                "aria-selected": flow.selectedId === o.id ? "true" : "false",
                                className: `ccs-candidate${flow.selectedId === o.id ? " ccs-on" : ""}`,
                                onClick: () => verifySelect(o.id),
                                children: [
                                    jsxs("span", {
                                        children: [
                                            jsx("strong", { children: o.n || o.id }),
                                            o.al ? jsx("small", { className: "ccs-muted", children: ` · ${o.al}` }) : null
                                        ]
                                    }),
                                    jsx("span", { className: "ccs-cat-badge", children: (engine.CATEGORY_LABELS && engine.CATEGORY_LABELS[o.c]) || o.c || "" })
                                ]
                            })
                        }, o.id))
                    })
                    : jsx("p", { className: "ccs-empty-inline", children: "No match found. Try another name or acronym, or broaden the search." }),
                flow.broaden > 0 ? jsx("p", { className: "ccs-muted ccs-small", children: "Showing broadened search matches." }) : null
            ]
        })
    }) : jsxs(Modal, {
        open: true,
        title: `Order Qualifiers${flow.selectedId && engine.O[flow.selectedId] ? ` — ${engine.O[flow.selectedId].n}` : ""}`,
        onClose: verifyCancel,
        size: "md",
        footer: jsxs(React.Fragment, {
            children: [
                jsx("button", { type: "button", className: "ccs-btn", onClick: () => setFlow(prev => prev ? Object.assign({}, prev, { stage: "verify", error: "" }) : prev), children: "Back" }),
                jsx("button", { type: "button", className: "ccs-btn", onClick: verifyCancel, children: "Cancel" }),
                jsx("button", { type: "button", className: "ccs-btn ccs-btn-primary", onClick: qualifyConfirm, children: "Confirm Order" })
            ]
        }),
        children: jsxs("div", {
            className: "ccs-qualifiers",
            children: [
                jsx("p", { className: "ccs-order-query", children: flow.line }),
                flow.error ? jsx("p", { className: "ccs-error-line", role: "alert", children: flow.error }) : null,
                jsxs("label", {
                    className: "ccs-field",
                    children: [
                        jsx("span", { children: "Route" }),
                        jsx("select", {
                            value: flow.route || "",
                            onChange: e => setFlow(prev => Object.assign({}, prev, { route: e.target.value, error: "" })),
                            children: [
                                jsx("option", { value: "", children: "Choose route" }),
                                ...Object.keys(engine.ROUTES || {}).map(k => jsx("option", { value: k, children: `${k} · ${engine.ROUTES[k]}` }, k))
                            ]
                        })
                    ]
                }),
                jsxs("label", {
                    className: "ccs-field",
                    children: [
                        jsx("span", { children: "Administration" }),
                        jsx("select", {
                            value: flow.administration || "",
                            onChange: e => setFlow(prev => Object.assign({}, prev, { administration: e.target.value, error: "" })),
                            children: [
                                jsx("option", { value: "", children: "Choose administration" }),
                                flow.profile && flow.profile.fluid ? null : jsx("option", { value: "once", children: "One time" }),
                                jsx("option", { value: "continuous", children: "Continuous" })
                            ]
                        })
                    ]
                }),
                jsx("p", { className: "ccs-muted ccs-small", children: flow.profile && flow.profile.fluid ? "IV fluids must be ordered as a continuous infusion." : "Choose the route and frequency modeled for this order. Continuous treatments can be discontinued later." })
            ]
        })
    })) : null;

    const cancelModal = jsx(ConfirmDialog, {
        open: cancelTarget != null,
        title: "Cancel Order",
        message: (() => {
            if (cancelTarget == null) return "";
            const rec = typeof cancelTarget === "number" ? st.orders[cancelTarget] : cancelTarget.rec;
            if (!rec) return "";
            const O = engine.O[rec.id] || { n: rec.id };
            return jsxs("div", {
                children: [
                    jsx("p", { children: jsx("strong", { children: O.n || rec.id }) }),
                    jsx("p", { children: rec.text ? "Discontinue this active therapy?" : "Cancel this pending order?" })
                ]
            });
        })(),
        confirmLabel: (() => {
            if (cancelTarget == null) return "Confirm";
            const rec = typeof cancelTarget === "number" ? st.orders[cancelTarget] : cancelTarget.rec;
            return rec && rec.text ? "Discontinue" : "Cancel Order";
        })(),
        danger: true,
        onConfirm: confirmCancel,
        onCancel: () => setCancelTarget(null)
    });

    const backModal = jsx(Modal, {
        open: backOpen,
        title: isExamRun ? "Exam Case Options" : "Leave Case?",
        onClose: () => setBackOpen(false),
        size: "sm",
        footer: isExamRun
            ? jsxs(React.Fragment, {
                children: [
                    jsx("button", { type: "button", className: "ccs-btn", onClick: () => setBackOpen(false), children: "Keep Working" }),
                    jsx("button", { type: "button", className: "ccs-btn", onClick: restartCurrentCase, children: "Restart Current Case" }),
                    jsx("button", { type: "button", className: "ccs-btn ccs-btn-primary", onClick: leaveExamToDashboard, children: "Exit to Dashboard" })
                ]
            })
            : jsxs(React.Fragment, {
                children: [
                    jsx("button", { type: "button", className: "ccs-btn", onClick: () => setBackOpen(false), children: "Keep Working" }),
                    jsx("button", { type: "button", className: "ccs-btn ccs-btn-danger", onClick: leavePracticeNow, children: "Leave Case" })
                ]
            }),
        children: isExamRun
            ? jsxs("div", {
                children: [
                    jsx("p", { children: "Your exam progress is saved. Restarting restarts this case from the beginning with the same remaining exam cases." }),
                    jsx("p", { className: "ccs-muted ccs-small", children: `Case ${Math.min(examTotal, examIndex + 1)} of ${examTotal} · Results already recorded for earlier cases stay saved.` })
                ]
            })
            : jsxs("div", {
                children: [
                    jsx("p", { children: "Leave this case? Progress in this attempt will be lost." }),
                    st.orders.length || st.examHistory.length || st.t > 0 ? jsx("p", { className: "ccs-muted ccs-small", children: `Current attempt: ${st.orders.length} order(s), ${st.examHistory.length} exam(s), clock advanced ${st.t} min.` }) : null
                ]
            })
    });

    const endModal = jsx(ConfirmDialog, {
        open: endOpen,
        title: "End Case Now",
        message: "End this case now? You will get a final orders window to add or cancel orders, then enter your diagnosis and be scored.",
        confirmLabel: "End Case",
        danger: true,
        onConfirm: confirmEnd,
        onCancel: () => setEndOpen(false)
    });

    const switchModal = jsx(ConfirmDialog, {
        open: switchPracticeOpen,
        title: "Switch to Practice Mode?",
        message: "The examination provides no hints or coaching. Switching this attempt to practice mode allows optional hints and marks the attempt as assisted.",
        confirmLabel: "Switch to Practice",
        onConfirm: switchToPracticeAndHint,
        onCancel: () => { setSwitchPracticeOpen(false); setPendingSwitchExam(false); }
    });

    const resultDialog = jsx(Modal, {
        open: !!resultModal,
        title: resultModal ? resultModal.title : "New Results",
        onClose: () => setResultModal(null),
        size: "md",
        footer: jsx("button", { type: "button", className: "ccs-btn ccs-btn-primary", onClick: () => setResultModal(null), children: "Close" }),
        children: resultModal ? jsx("div", {
            className: "ccs-findings",
            children: resultModal.entries.map((entry, i) => jsx("div", { className: "ccs-finding-entry", children: jsx(FormattedText, { text: entry }) }, i))
        }) : null
    });

    if (!intakeDone) {
        return jsx("section", {
            className: "mm-ccs-root ccs-workspace ccs-intake-shell",
            "aria-label": "CCS case intake",
            children: jsx(IntakeModals, {
                caseObj,
                engine,
                onDone: finishIntake
            })
        });
    }

    return jsxs("section", {
        className: "mm-ccs-root ccs-workspace",
        "aria-label": "CCS case workspace",
        children: [
            header,
            interruptBanner,
            finalBanner,
            nav,
            body,
            jsxs("footer", {
                className: "ccs-ws-foot",
                children: [
                    jsx("div", {
                        className: "ccs-ws-foot-left",
                        children: jsxs("button", {
                            type: "button",
                            className: "ccs-btn ccs-btn-subtle",
                            onClick: requestBack,
                            children: [jsx(ArrowLeftIcon, { size: 14, "aria-hidden": "true" }), " Case list"]
                        })
                    }),
                    phase === "run" ? jsx("button", {
                        type: "button",
                        className: "ccs-btn ccs-btn-danger-subtle",
                        onClick: requestEnd,
                        children: [jsx(TrashIcon, { size: 14, "aria-hidden": "true" }), " End Case Now"]
                    }) : null
                ]
            }),
            peOpen ? jsx(PEDialog, {
                engine,
                getState: () => stateRef.current,
                onApply: applyPE,
                onClose: () => { setPeOpen(false); rerender(); }
            }) : null,
            orderInputOpen ? jsx(Modal, {
                open: true,
                title: "Order Input",
                onClose: () => { setOrderInputOpen(false); setOrderError(""); },
                size: "md",
                footer: jsxs(React.Fragment, {
                    children: [
                        jsx("button", { type: "button", className: "ccs-btn", onClick: () => { setOrderInputOpen(false); setOrderError(""); }, children: "Cancel" }),
                        jsx("button", { type: "button", className: "ccs-btn ccs-btn-primary", onClick: submitOrderInput, children: "Confirm Orders" })
                    ]
                }),
                children: jsxs("div", {
                    className: "ccs-order-input",
                    children: [
                        jsx("label", { className: "ccs-muted ccs-small", htmlFor: "ccs-order-text", children: "Enter orders one per line (names, abbreviations, or accepted order phrases)." }),
                        jsx("textarea", {
                            id: "ccs-order-text",
                            className: "ccs-textarea",
                            rows: 9,
                            value: orderText,
                            placeholder: "enter your orders here… (one per line)",
                            autoCapitalize: "none",
                            spellCheck: false,
                            "data-autofocus": true,
                            onChange: e => setOrderText(e.target.value)
                        }),
                        orderError ? jsx("p", { className: "ccs-error-line", role: "alert", children: orderError }) : null
                    ]
                })
            }) : null,
            reevalOpen ? jsx(ReevaluateDialog, {
                engine,
                getState: () => stateRef.current,
                onApply: applyReevaluate,
                onClose: () => setReevalOpen(false)
            }) : null,
            locOpen ? jsx(LocationDialog, {
                engine,
                getState: () => stateRef.current,
                onMove: applyMove,
                onClose: () => { setLocOpen(false); rerender(); }
            }) : null,
            flowModal,
            cancelModal,
            backModal,
            endModal,
            switchModal,
            resultDialog
        ]
    });
}

export { CaseWorkspace, Modal, ConfirmDialog, resultsFor, unreadResults };
export default CaseWorkspace;
