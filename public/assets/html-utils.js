// html-utils.js - one home for HTML text helpers.
//
// escapeHtml: the four characters that must never survive as markup in
// interpolated text (& < > "). Single quotes are left alone because every
// caller interpolates into text content or double-quoted attributes.
//
// decodeHtmlEntities: numeric character references (decimal and hex) only.
// Named entities are not decoded - the content databases emit numeric
// references, and a full named-entity table would be a large dependency.
// Invalid or out-of-range code points are left as the original text instead
// of throwing from String.fromCodePoint.

export function escapeHtml(value) {
    return String(value == null ? "" : value)
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;");
}

function codePointFor(digits, radix) {
    const code = parseInt(digits, radix);
    if (!Number.isFinite(code) || code < 0 || code > 0x10ffff) return null;
    try {
        return String.fromCodePoint(code);
    } catch {
        return null;
    }
}

export function decodeHtmlEntities(value) {
    if (!value) return value;
    return String(value)
        .replace(/&#(\d+);/g, (match, digits) => codePointFor(digits, 10) ?? match)
        .replace(/&#x([0-9a-fA-F]+);/g, (match, digits) => codePointFor(digits, 16) ?? match);
}
