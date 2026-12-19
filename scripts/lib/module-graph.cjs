// module-graph.cjs — shared AST helpers for the import/export gate scripts.
//
// One parser configuration, one export-surface definition, one dependency
// walker. check-exports.cjs and check-imports.cjs both consume this so they
// can never disagree about what a module exports or imports.

"use strict";

const fs = require("fs");
const path = require("path");
const parser = require("@babel/parser");

const PARSE_OPTIONS = { sourceType: "module", plugins: ["jsx"] };

// Generated bundles are build output, not source. They are never scanned as
// source files, and named-import validation is skipped when they are targets.
const GENERATED_BUNDLE = /^(?:vendor.*|chunk-.*|index\.es-.*|purify\.es-.*|html2canvas-.*)\.js$/;

function isGeneratedBundle(file) {
    return GENERATED_BUNDLE.test(path.basename(file));
}

function parseModule(source) {
    return parser.parse(source, PARSE_OPTIONS);
}

function listModules(dir) {
    return fs
        .readdirSync(dir)
        .filter((f) => f.endsWith(".js") && !GENERATED_BUNDLE.test(f))
        .sort();
}

function isRelative(spec) {
    return spec.startsWith("./") || spec.startsWith("../");
}

function resolveRelative(fromFile, spec) {
    let target = path.resolve(path.dirname(fromFile), spec);
    if (path.extname(target) === "") target += ".js";
    return target;
}

function nameOf(node) {
    return node.name ?? node.value;
}

function declaredNames(pattern) {
    const out = [];
    const walkPattern = (n) => {
        if (!n) return;
        if (n.type === "Identifier") return out.push(n.name);
        if (n.type === "ObjectPattern") for (const p of n.properties) walkPattern(p.value ?? p.argument ?? p);
        if (n.type === "ArrayPattern") for (const el of n.elements) walkPattern(el);
        if (n.type === "RestElement") walkPattern(n.argument);
        if (n.type === "AssignmentPattern") walkPattern(n.left);
    };
    walkPattern(pattern);
    return out;
}

function collectDeclarationNames(declaration, names) {
    if (!declaration) return;
    if (declaration.id) names.add(declaration.id.name);
    if (declaration.type === "VariableDeclaration") {
        for (const d of declaration.declarations) {
            for (const n of declaredNames(d.id)) names.add(n);
        }
    }
}

// Public surface of a module:
//   named export specifiers + inline export function/class/const + default + export *
// `hasStar` means the surface is open (a name may exist through `export *`).
function exportSurface(ast) {
    const names = new Set();
    let hasStar = false;
    for (const st of ast.program.body) {
        if (st.type === "ExportNamedDeclaration") {
            collectDeclarationNames(st.declaration, names);
            for (const sp of st.specifiers || []) {
                if (sp.exported) names.add(nameOf(sp.exported));
            }
        } else if (st.type === "ExportDefaultDeclaration") {
            names.add("default");
        } else if (st.type === "ExportAllDeclaration") {
            if (st.exported) names.add(nameOf(st.exported));
            else hasStar = true;
        }
    }
    return { names, hasStar };
}

function walk(node, visit) {
    if (!node || typeof node !== "object") return;
    if (Array.isArray(node)) {
        for (const n of node) walk(n, visit);
        return;
    }
    if (typeof node.type !== "string") return;
    visit(node);
    for (const key of Object.keys(node)) {
        if (key === "loc" || key === "start" || key === "end" || key === "extra") continue;
        walk(node[key], visit);
    }
}

// Every static dependency of a module:
//   ImportDeclaration, `export … from`, literal dynamic import("./x.js")
// Each entry: { kind, source, line, named: [{ name, line }], hasDefault, hasNamespace }
function collectDependencies(ast) {
    const deps = [];
    walk(ast.program, (node) => {
        if (node.type === "ImportDeclaration") {
            deps.push({
                kind: "import",
                source: node.source.value,
                line: node.loc.start.line,
                named: node.specifiers
                    .filter((s) => s.type === "ImportSpecifier")
                    .map((s) => ({ name: nameOf(s.imported), line: s.loc.start.line })),
                hasDefault: node.specifiers.some((s) => s.type === "ImportDefaultSpecifier"),
                hasNamespace: node.specifiers.some((s) => s.type === "ImportNamespaceSpecifier"),
            });
        } else if (node.type === "ExportNamedDeclaration" && node.source) {
            deps.push({
                kind: "export",
                source: node.source.value,
                line: node.loc.start.line,
                named: (node.specifiers || [])
                    .filter((s) => s.type === "ExportSpecifier")
                    .map((s) => ({ name: nameOf(s.local), line: s.loc.start.line })),
                hasDefault: false,
                hasNamespace: false,
            });
        } else if (node.type === "ExportAllDeclaration" && node.source) {
            deps.push({
                kind: "export-all",
                source: node.source.value,
                line: node.loc.start.line,
                named: [],
                hasDefault: false,
                hasNamespace: false,
            });
        } else if (node.type === "ImportExpression" && node.source.type === "StringLiteral") {
            deps.push({
                kind: "dynamic",
                source: node.source.value,
                line: node.loc.start.line,
                named: [],
                hasDefault: false,
                hasNamespace: false,
            });
        } else if (
            node.type === "CallExpression" &&
            node.callee.type === "Import" &&
            node.arguments[0] &&
            node.arguments[0].type === "StringLiteral"
        ) {
            deps.push({
                kind: "dynamic",
                source: node.arguments[0].value,
                line: node.loc.start.line,
                named: [],
                hasDefault: false,
                hasNamespace: false,
            });
        }
    });
    return deps;
}

module.exports = {
    PARSE_OPTIONS,
    GENERATED_BUNDLE,
    isGeneratedBundle,
    parseModule,
    listModules,
    isRelative,
    resolveRelative,
    declaredNames,
    exportSurface,
    collectDependencies,
};
