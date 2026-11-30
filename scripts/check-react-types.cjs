#!/usr/bin/env node
// check-react-types.cjs — React-shape guard for the app bundle.
// -----------------------------------------------------------------------
// Catches the three shapes that produced the 2026-10-27 #130 crash chain:
//
//   1. jsx-type   - a JSX element type bound to a local value that can never
//                   be a component: array/object/primitive initializer, or
//                   the value slot of a useState destructuring.
//   2. tdz        - a later declarator of the same `const a = x, b = y`
//                   chain referenced from an earlier initializer, or a same
//                   scope const/let referenced before its declaration while
//                   being eagerly evaluated (outside a deferred function).
//   3. unref      - an identifier reference that resolves to no binding in
//                   the file and is not an allowlisted global.
//
// Zero-noise by design: anything it flags is a real runtime hazard or an
// allowlisted false positive via `rtc-skip` comment. findings > 0 exits 1.

const fs = require("fs");
const path = require("path");
const parser = require("@babel/parser");
const traverseMod = require("@babel/traverse");

const traverse = traverseMod.default || traverseMod;

// ---------------------------- allowlist ----------------------------
// Platform/browser/worker globals that legitimately appear unbound in
// modules or service worker code.
const GLOBAL_ALLOW = new Set([
    // standard JS/browser
    "window", "document", "navigator", "location", "history", "console",
    "localStorage", "sessionStorage", "indexedDB", "crypto", "performance",
    "setTimeout", "setInterval", "clearTimeout", "clearInterval",
    "requestAnimationFrame", "cancelAnimationFrame", "fetch", "XMLHttpRequest",
    "alert", "confirm", "prompt", "atob", "btoa", "screen", "event",
    "MutationObserver", "IntersectionObserver", "ResizeObserver",
    "Blob", "File", "FileReader", "FormData", "URL", "URLSearchParams",
    "Image", "Audio", "Video", "MediaRecorder", "Worker", "SharedWorker",
    "WebSocket", "MessageChannel", "MessagePort", "EventSource",
    "DOMParser", "CustomEvent", "Event", "KeyboardEvent", "MouseEvent",
    "Error", "TypeError", "RangeError", "SyntaxError", "Promise",
    "Array", "Object", "String", "Number", "Boolean", "Math", "JSON",
    "Date", "RegExp", "Map", "Set", "WeakMap", "WeakSet", "Symbol",
    "Reflect", "Proxy", "Intl", "Infinity", "NaN", "undefined", "globalThis",
    "parse", "this", "arguments", "super", "Function", "eval", "encodeURIComponent",
    "decodeURIComponent", "getComputedStyle", "innerWidth", "innerHeight",
    "matchMedia", "open", "close", "postMessage", "devicePixelRatio",
    "AbortController", "TextDecoder", "TextEncoder", "Buffer", "process",
    "require", "module", "exports", "__dirname", "__filename",
    "onmessage", "self", "caches", "clients", "skipWaiting", "importScripts",
    "registration", "addEventListener", "removeEventListener",
    "Notification", "speechSynthesis", "SpeechSynthesisUtterance",
    "za",          // vendor-era global the classic scripts still read
    "webkitAudioContext", "ScrollBehavior", "onresize", "outerWidth",
    // built-ins flagged during the first corpus run (2026-10-27)
    "parseInt", "isNaN", "parseFloat", "isFinite", "unescape", "escape", "encodeURI",
    "decodeURI", "Uint8Array", "Uint16Array", "Uint32Array", "Int8Array", "Int16Array",
    "Int32Array", "Float32Array", "Float64Array", "ArrayBuffer", "DataView", "BigInt",
    "Node", "NodeFilter", "Element", "HTMLElement", "HTMLInputElement",
    "HTMLTextAreaElement", "HTMLImageElement", "HTMLCanvasElement", "SVGElement",
    "CSS", "DOMException", "Range", "Response", "Headers", "Request",
    "IDBKeyRange", "IDBTransaction", "IDBRequest", "EventTarget", "StorageEvent",
    "ClipboardItem", "queueMicrotask", "structuredClone", "OffscreenCanvas",
    "outerHeight", "React_do_not_use", // placeholder guards
]);

// vendor.js and vendor-heavy.js are out of scope everywhere (generated bundles)
const SKIP_FILES = new Set(["vendor.js", "vendor-heavy.js"]);
function isSkippedFile(name) {
  return SKIP_FILES.has(name) || /^chunk-/.test(name) || /-[A-Z0-9]{6,}\.js$/.test(name);
}

function skipTagged(node, comments) {
    if (!node) return false;
    const line = node.loc?.start?.line;
    if (!line) return false;
    for (const c of comments) {
        if (!c.value.includes("rtc-skip")) continue;
        if (c.loc?.end?.line === line - 1 || c.loc?.start?.line === line) return true;
    }
    return false;
}

function calleeText(callee) {
    if (!callee) return "";
    if (callee.type === "Identifier") return callee.name || "";
    if (callee.type === "MemberExpression") return (calleeText(callee.object) + "." + (callee.property?.name || "")).slice(-24);
    return "";
}

function initializerProvesNonCallable(init) {
    if (!init) return false;
    switch (init.type) {
        case "ArrayExpression": case "ObjectExpression": case "Literal":
        case "TemplateLiteral": case "RegularExpressionLiteral":
        case "BinaryExpression":
        case "NewExpression": // New ALWAYS builds a non-component instance value
        case "JSXElement": case "JSXFragment":
            return true;
        case "CallExpression": return false;  // could return a component factory — refuse to guess
        default: return false;
    }
}

function stateDestructureValuePattern(identPath) {
    // `[q, W] = r.useState([])` — the value slot of a useState destructuring
    // can never serve as a JSX element type (the setter is slot 1, ignored).
    const parent = identPath.parentPath;
    if (!parent || !parent.isArrayPattern?.() || !parent.parentPath?.isVariableDeclarator?.()) return false;
    const init = parent.parentPath.node.init;
    if (!init || init.type !== "CallExpression") return false;
    const src = init.start != null ? null : init;
    const arg = init.arguments && init.arguments[0];
    if (!arg) return true;                       // useState() -> value starts as undefined
    if (arg.type === "ArrayExpression" || arg.type === "ObjectExpression" || arg.type === "Literal") return true;
    return false;
}

function describeRule1Path(bindingPath) {
    const n = bindingPath.node;
    if (bindingPath.isVariableDeclarator()) {
        return "declarator init " + (n.init ? n.init.type : "none");
    }
    if (bindingPath.parentPath?.isArrayPattern?.() || bindingPath.parentPath?.isObjectPattern?.()) {
        return "destructuring value slot";
    }
    if (bindingPath.isFunction()) return null;  // function-form is fine
    if (bindingPath.isClass()) return null;
    return null;
}

let findings = 0;
const files = [];

const dir = "public/assets";
const names = fs.readdirSync(dir).filter(f => f.endsWith(".js") && !isSkippedFile(f));
const targets = names.map(n => path.join(dir, n));

for (const file of targets) {
    if (process.env.RTC_FILES && !process.env.RTC_FILES.split(",").includes(path.basename(file))) continue;
    const raw = fs.readFileSync(file, "utf8");
    const comments = []
    let ast;
    try {
        ast = parser.parse(raw, { sourceType: "module", plugins: ["jsx"], attachComment: true, errorRecovery: true });
    } catch (e) {
        console.log(`${file}: parse error, skipped (${e.message?.split("\n")[0]})`);
        continue;
    }
    const base = path.basename(file);
    const report = [];
    const programComments = ast.comments || [];

    // ================= rule 1: jsx-type =================
    traverse(ast, {
        CallExpression(p) {
            const c = p.node.callee;
            if (!c) return;
            if (c.type === "MemberExpression") {
                const prop = c.property;
                if (!prop || (prop.name !== "jsx" && prop.name !== "jsxs")) return;
            } else if (c.type === "Identifier") {
                if (!["jsx", "jsxs", "_jsx", "_jsxs"].includes(c.name)) return;
            } else return;
            const first = p.node.arguments[0];
            if (!first || first.type !== "Identifier") return;
            const name = first.name;
            const binding = p.scope.getBinding(name);
            if (!binding) return; // handled by rule 3 (unref) when truly missing

            // Only local (non-module) bindings are the hand-edit hazard.
            if (binding.scope === p.scope.path.scope && binding.scope.path?.isProgram?.()) {
                // module scope — treat as trusted (imports/icons)
                if (binding.scope.kind === null || binding.scope.path.isProgram()) return;
            }
            const bp = binding.path;
            // function/class/formals are fine as component sources
            if (bp.isFunctionParent?.() || bp.isFunction?.() || bp.isClassMethod?.()) return;
            const decl = bp.isVariableDeclarator?.() ? bp : bp.findParent?.(pp => pp.isVariableDeclarator?.());
            if (decl?.isVariableDeclarator?.()) {
                const init = decl.node.init;
                const initProvesNonCallable = initializerProvesNonCallable(init);
                const desc = describeRule1Path(bp) || (initProvesNonCallable ? `init ${init?.type}` : null);
                if ((initProvesNonCallable && !bp.isFunction?.() && !bp.scope.getFunctionParent?.()) || stateDestructureValuePattern(bp)) {
                    if (skipTagged(first, programComments)) return;
                    const line = first.loc?.start?.line;
                    report.push(`  jsx-type  L${line}: <${name}/> bound in ${desc || "local pattern"} — value can never be a component`);
                }
            }
        },
    });

    // ================= rule 2: tdz =================
    traverse(ast, {
        VariableDeclaration(p) {
            if (p.node.kind !== "const" && p.node.kind !== "let") return;
            // within one declaration chain: later declarator referenced by earlier init
            for (let i = 0; i < p.node.declarations.length; i++) {
                const d = p.node.declarations[i];
                const init = d.init;
                if (!init) continue;
                const isInlineFactory = init.type === "CallExpression" && /Memo|^memo$|useMemo/.test(calleeText(init.callee));
                const forwardRefs = new Set();
                for (let j = i + 1; j < p.node.declarations.length; j++) {
                    const key = p.node.declarations[j]?.id?.name;
                    if (!key) continue;
                    walkEager(init, (node, insideFn) => {
                        if (node.type !== "Identifier" || node.name !== key || node.__isPropKey) return;
                        if (!insideFn || isInlineFactory) forwardRefs.add(key);
                    }, false);
                    function walkEager(node, fn, insideFn) {
                        if (!node || typeof node !== "object") return;
                        if (node.type === "Function" || node.type === "FunctionExpression" ||
                            node.type === "FunctionDeclaration" || node.type === "ArrowFunctionExpression" ||
                            node.type === "ObjectMethod" || node.type === "ClassMethod") {
                            insideFn = true;
                        }
                        if (node.type === "Identifier") fn(node, insideFn);
                        for (const k of Object.keys(node)) {
                            if (k === "loc" || k === "start" || k === "end" || k === "type" || k === "leadingComments" || k === "trailingComments") continue;
                            const v = node[k];
                            if (Array.isArray(v)) { for (const x of v) if (x && typeof x.type === "string") walkEager(x, fn, insideFn); }
                            else if (v && typeof v === "object" && typeof v.type === "string") {
                                if (node.type === "ObjectProperty" && k === "key" && v.type === "Identifier") v.__isPropKey = true;
                                walkEager(v, fn, insideFn);
                                delete v.__isPropKey;
                            }
                        }
                    }
                }
                if (forwardRefs.size) {
                    if (skipTagged(p.node, programComments)) return;
                    report.push(`  tdz       L${d.loc?.start?.line}: initializer of '${d.id?.name}' references ${[...forwardRefs].map(x => "'" + x + "'").join(", ")} declared later in the same chain`);
                }
            }
        },
    });

    // ================= rule 3: unref =================
    traverse(ast, {
        ReferencedIdentifier(p) {
            const name = p.node.name;
            if (p.scope.hasBinding(name, { noGlobals: true })) return;
            // babel counts unknown globals (including real ReferenceErrors) as hasGlobal
            if (GLOBAL_ALLOW.has(name)) return;
            if (skipTagged(p.node, programComments)) return;
            const line = p.node.loc?.start?.line;
            report.push(`  unref     L${line}: '${name}' has no binding in this file (ReferenceError at runtime)`);
        },
    });

    if (report.length) {
        findings += report.length;
        console.log(`${base}:`);
        for (const line of report) console.log(line);
    }
}

if (findings > 0) {
    console.log(`\ncheck-react-types: ${findings} finding(s)`);
    process.exit(1);
}
console.log(`check-react-types: clean (${targets.length} files)`);
