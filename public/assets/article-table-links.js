// ----------------------------------------------------------------
// article-table-links.js — strict resolution of in-article table links
// ----------------------------------------------------------------
// Some library formats reference their tables from the article body with an
// anchor whose label reads "table N" (carrying a table icon). The href is one
// of two shapes:
//
//   href="#12345"  — an id inside the same article
//   href="12345"   — a bare numeric id (a packaging-time CMS id)
//
// Neither shape is trustworthy on its own. The same kind of database can ship
// the table inline under a *different* id, keep only the link, or ship the id
// on an unrelated keyword span. Resolving by "closest id" would scroll to a
// keyword, and resolving by ordinal ("table N" -> Nth <table>) would open the
// wrong table whenever the counts disagree.
//
// So resolution is strict: the id must match an element AND that element must
// be a table target. Anything else resolves to null and the caller reports the
// table as unavailable instead of opening something else.
//
// Pure helpers — no DOM construction, no vendor imports, no publisher names.
// ----------------------------------------------------------------

/**
 * True when an anchor is a table reference: the content marks it with a table
 * icon, or its label reads "table N". "Table of contents" is a section link,
 * not a table.
 */
export function isTableReferenceLink(anchor) {
    if (!anchor) return false;
    if (typeof anchor.querySelector === "function" && anchor.querySelector(".article-icon-table")) return true;
    const label = String(anchor.textContent || "").replace(/\u00a0/g, " ").replace(/\s+/g, " ").trim();
    return /^table\b/i.test(label) && !/^table\s+of\b/i.test(label);
}

/**
 * The only elements a table reference may point at: the table itself, the
 * element that wraps exactly one table (markup padding like `<br>`/`<p>` is
 * common), or an exact-id image wrapper holding exactly one image (a table
 * shipped as a bitmap). A keyword span, a heading, an empty element, or a
 * container holding several tables/images is ambiguous and is NOT a target.
 */
export function isTableTargetElement(el) {
    if (!el) return false;
    const tag = String(el.tagName || "").toUpperCase();
    if (tag === "TABLE" || tag === "IMG") return true;
    if (typeof el.querySelectorAll !== "function") return false;
    const tables = el.querySelectorAll("table").length;
    if (tables > 1) return false;
    if (tables === 1) return true;
    return el.querySelectorAll("img").length === 1;
}

/**
 * Resolve a table reference against the rendered article. Returns the element
 * only when its own id matches AND it is a table target; stale ids and
 * keyword/heading collisions return null, so a table link can never scroll to,
 * zoom, or open something that is not the table it names.
 */
export function resolveTableReference(root, id) {
    if (!root || id == null) return null;
    const wanted = String(id);
    if (!wanted) return null;
    const nodes = typeof root.querySelectorAll === "function" ? root.querySelectorAll("[id]") : [];
    for (const node of nodes) {
        if (node.getAttribute && node.getAttribute("id") === wanted && isTableTargetElement(node)) return node;
    }
    return null;
}
