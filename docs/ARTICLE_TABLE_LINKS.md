# In-article table links

How a library article's **"table N"** link resolves, what the shipped data
actually contains, and why the reader never guesses.

Related: `docs/OPEN_SOURCE_PUBLISHER_TARGETING_AUDIT.md` (capability model),
`public/assets/article-table-links.js` (resolver),
`public/assets/DatabaseReaderAdapter.js` (click handler).

---

## 1. The two link shapes

Article HTML references its tables with an anchor carrying a table icon and a
label like `table 1`:

```html
<a href="#12345"><span class="article-icon-table" data-element-text="table#: "> </span>table 1</a>
<a href="12345"><span class="article-icon-table" data-element-text="table#: "> </span>table 1</a>
```

* `href="#12345"` — an element id **inside the same article**.
* `href="12345"` — a **bare numeric id** left over from the content CMS.

`#12345` is capturable at render time. `12345` is not an id in the document at
all — it was assigned before packaging and only matches its target by luck.

## 2. Measured state of a shipped library

`uworldstep1library-september-2026` (`Docs` 1 899 rows, `TOC` 17 952 rows,
tables `Docs` / `TOC` / `Search` / `images` / `logs` / `spell` — **no
`Graphics` table**, zero `appAction` links in any document).

Of 3 351 `table N` links:

| shape | count | outcome |
|---|---|---|
| `#id` | 2 337 | 2 326 resolve: **2 298** wrap exactly one `<table>`, **28** exactly one `<img>` (table shipped as a bitmap); 11 ids are missing |
| bare numeric id | 1 014 (509 docs) | 773 match nothing anywhere in the library; 241 collide with *some* element id, and 237 of those are a **keyword `<span>`** — only ~4 hit a `div` that happens to hold a table (in a different article) |

The reported case — `Alzheimer disease` (`Docs.id 1113`) — is the common one:

* its four links are `70520`, `13810`, `72243`, `64376`;
* `Docs` ids only reach 1 898, so none of them exists;
* `TOC.id 13810` is "Resting membrane potential" — an unrelated collision;
* `data-keyword-id="70520"` is the span "labyrinthine artery" in *Anatomy: Ear*;
* the article contains **0 inline `<table>` elements** — the tables were never
  packaged, so there is nothing to scroll to.

Even in docs that *do* ship inline tables, the href id is not the table's div
id (e.g. doc 657: link → `32094`, table wrapper → `31997`), because ids are
regenerated at packaging time.

## 3. Why not UpToDate-style popups

UpToDate tables live in a separate `Graphics` table and are referenced through
`javascript:appAction(...)`; the reader pops them via the
`external-graphics` capability (`reader-capabilities.js`). A library without a
`Graphics` table has nothing external to pop — its tables are (or were) inline
in the body. So the UWorld Step 1 library can never produce a popup, and the
capability model correctly gives it no `external-graphics`.

## 4. Resolution rule (what the reader does)

`public/assets/article-table-links.js`:

| helper | rule |
|---|---|
| `isTableReferenceLink(anchor)` | has a `.article-icon-table` child, **or** its label starts with `table` and is not `table of…` |
| `isTableTargetElement(el)` | is a `<table>`/`<img>`, or its subtree holds **exactly one** table, or exactly one image; anything ambiguous (2+ tables, 2+ images, empty) is refused |
| `resolveTableReference(root, id)` | the element whose **own id** equals the id **and** which passes `isTableTargetElement`; otherwise `null` |

Click behaviour:

* table target → smooth-scroll it into view;
* single-image target → open the image viewer (bitmap table);
* unresolved → toast *"Table unavailable — this library does not include the
  table this link points to."*

The resolver runs **before** the generic anchor/`#`-scroll branch, so a table
link can never scroll to a keyword span, a heading, a `<br>`, or the wrong
table, and can never be treated as document navigation.

## 5. Rejected alternatives

| idea | why not |
|---|---|
| map `table N` → the Nth `<table>` in the article | counts disagree with the links: 62 docs have equal counts, 34 have more tables than links, 80 have more links than tables. It would open a wrong table in 114 docs. |
| resolve the id against `Docs` / `TOC` | bare ids are CMS ids, not doc ids: 773 of 1 014 match nothing, and the ones that do match by coincidence (e.g. `13810` → "Resting membrane potential"). |
| "closest element with that id" (`document.getElementById`) | 237 matches are keyword spans; the reader would scroll to a word. |
| recover tables from the source publisher DB | not present in the shipped database; there is no field to recover them from. |

## 6. If tables should ever appear for such a library

That is a **packaging** fix, not a reader fix: the exporter must inline the
table markup under the id the link names (or emit `Graphics` rows and declare
the `external-graphics` capability). Until then the reader stays strict and
reports the table as unavailable, which is the only honest outcome available
from the data.
