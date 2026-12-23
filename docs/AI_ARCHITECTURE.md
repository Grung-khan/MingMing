# AI Architecture and Safety

Status: implemented (2026-12). The design was locked 2026-12-20; this document describes the shipped state. Manual checks live in `docs/AI_VERIFICATION.md`.

Online sources (NCBI) are implemented in both AI surfaces: the Rust transport, the JS tool executor, and the question-bank and reader chat wiring. They stay opt-in, Tauri-only and confined (see [Online sources (NCBI)](#online-sources-ncbi)).

## Scope

- Question-bank session: `Explanation | AI` tabs in the explanation pane, an AI explanation card, and AI chat.
- Article reader: an AI chat pane beside the article, with selection handoff and grounding in the open library.
- Optional grounding in one on-disk library, in both surfaces.
- Optional online grounding in public literature (PubMed and PubMed Central via NCBI), Tauri-only and off by default.
- Optional per-bank prefetch of AI explanations.
- User-editable chat and explanation-style prompts.
- The existing AI flashcard and walkthrough generation stays.

## Surfaces

| Surface | Contents |
|---|---|
| Explanation pane (qbank) | `Explanation` tab (provided DB text) and `AI` tab (AI explanation + chat). |
| AI tab header | Availability dot, selected library + power switch, prefetch state, clear chat, saved-explanation trash, and the compact AI diagnostics toggle. |
| AI tab body | AI explanation card with figure cards, chat thread, composer, suggested prompts. |
| AI status line | One shared `AiStatusLine` in both surfaces: the tool tag, the source (`chat` / `reader`) and a bounded label naming the current query or document id. |
| Reader AI pane | Chat beside the article: right-hand split, bottom sheet, or full-screen on mobile. Its header holds the library chip, the independent-review badge and the compact diagnostics. |
| Reader selection toolbar | `Ask AI` pins the selection and opens the chat. |
| Results screen | Wrong-answer digest, one request per system group; the card can save the digest to the notebook, and Settings → AI → "Save AI digests to notes" auto-saves each finished run once. A separate action generates AI flashcards from the missed questions (confirmed, sequential, abortable) into the `AI - Missed questions` deck. |
| Settings → AI | Connection, model preference + Refresh, explanation persistence, prompt editors, read-only prompt inventory, library grounding, online sources, send images, independent review, concise explanations, privacy preview, disclaimer. |
| Bank settings | Per-bank `Always use AI explanation` and optional library choice. |

AI Overview stays as the quick action under the question stem. There is no floating AI chat overlay.

## Shared chat core

`ai-chat-session.js` (`useAiChatSession`) is the domain-neutral chat machine. It owns:

- one abortable send at a time, plus a request-generation and scope-id guard so a late reply cannot land under the next question or article;
- confined tool sessions per chat: one local library session, opened only when the selection is registered and matches what the UI shows, and one optional online NCBI session;
- citation chips (local and online), tool activity, per-send tool counters, and optional saved-history plumbing.

The transport trims history to 24 messages / 24 000 characters per request unless a caller overrides it (`MAX_CHAT_HISTORY_MESSAGES`, `MAX_CHAT_HISTORY_CHARS`).

A caller supplies its domain through a `turnAdapter`: `isReady()`, `readinessError()`, `buildTurn({messages, latestUserMessage})` → `{systemPrompt, images?, tools?, maxToolRounds?, historyOptions?}`, `suggestions()` and `citationMeta()`. `history` is optional (`load` / `save` / `clear`); without it the thread is RAM only.

Two wrappers:

- `qbank.js` `useAiTutorChat` — intent classifier, rolling tutoring memory, saved-walkthrough grounding, prompt assembly, and a per-bank, per-question history identity.
- `reader-ai-chat.js` `useReaderAiChat` — bounded article context, reader mode snippet, grounding hint, and per-article RAM history.

Shared presentational modules:

- `ai-markdown.js` renders model markdown (inline bold/italic/code, tables, lists, headings, blockquotes, code fences). Links keep only an `http(s)`/`mailto` scheme. Input is capped at 50 000 characters with a visible truncation marker.
- `ai-chat-ui.js` holds the message list, composer, citation chips, tool-activity line, the shared `AiStatusLine`, the `AiDiagnostics` header block and the `AiFigureStrip` figure cards.
- `ai-diagnostics.js` is the UI-free row vocabulary both surfaces use, so their labels cannot drift.
- `reader-ai-pane.js` is the reader shell (header, library chip, diagnostics, thread, composer). It owns only the draft text; the caller supplies the chat machine and every action.

The composer is one field with one action control: it sends when idle and becomes Stop while a response runs. Enter sends, Shift+Enter inserts a newline, and an IME composition Enter is ignored.

## Reader AI chat

- **Gate:** the reader setting `AI chatbot`, default off, toggled from the reader top bar (also in reader settings). Turning it off closes the pane.
- **Layout:** on desktop with a content width of at least 680 px, a right-hand split column, resizable from 300 px to `min(640 px, 45% of content width)` and persisted as `MM_reader_settings.aiChatWidth` (default 380). Below 680 px it is a bottom sheet (`min(60vh, 560px)`). On mobile it is a full-screen dialog portal.
- **Selection handoff:** selecting article text offers `Ask AI`. It pins the selection, opens the chat, and shows a chip above the composer. Sending consumes the selection; closing the chat or changing the article clears it.
- **History:** per-article RAM only, a `Map` keyed by document id. Nothing is written to WebStorage or disk. The library is deliberately not part of the key, so registration completing never resets the thread.
- **Modes:** internal snippets (`reader-summarize`, `reader-explain-selection`, `reader-find-related`, `reader-define`, `reader-quiz`) are picked per turn from the message, the selection and the library state. There is no mode selector UI.
- **Grounding:** the chat is bound to the library open in the reader; no other library is reachable. When the chat opens, that library is registered through the app's local database service. The composer status is `off` (setting off), `pending` (registration not settled; send is blocked), `ready`, or `unavailable` (answers without library tools; retry offered). Only a locally imported library can register.
- **Online sources:** when the switch is on and the Tauri bridge exists, a separate confined NCBI session joins the same chat. It is independent of library grounding and never replaces it.
- **Persistence:** none. Chat is never saved.

## AI context

### Reader context

`ai-reader-context.js` builds the reader context every turn. It is bounded, not user-toggleable, and never emits a path, database id or key.

| Field | Cap | Notes |
|---|---|---|
| Selected text | 2000 chars | Protected: shortened only when the total cap cannot hold it, never dropped for another section |
| Section text | 4000 chars | Current section, resolved from the nav element, a heading match, the indexed section, or the mounted container |
| TOC path | 300 chars | Labels only |
| Article excerpt | 8000 chars | Only when the user plainly asks for the whole article |
| Total | 10 000 chars | Sections are all-or-nothing; one that does not fit is omitted |

The article title and document id are included (a doc id that looks like a path is omitted). The library is named, never located.

### Question-bank context

`ai-context.js` is the only place that decides what question data may be sent. Field defaults live in `CONTEXT_FIELD_DEFAULTS` (notes off, everything else on); the hard cap is 12 000 characters.

| Field | Default | Notes |
|---|---|---|
| Question stem | on | Plain text. |
| Answer choices | on | Rendered labels from the app, not DB row order. |
| Correct answer | on | Concept and label. |
| User answer | on | Selected label. |
| Provided explanation | on | Grounding reference, not text to copy. |
| Lab/table summary | on | Cleaned text. |
| Image attachments | on | Sent only when the request allows images. |
| Attempt history | on | Count, prior choice, time, hint. No other question text. |
| Notes | off | Only for the current question/topic when enabled. |
| Library excerpts | only when a library is selected | Retrieved through the confined tools. |

Never sent: other questions, other users' data, file paths, API keys, full libraries, or data from an unselected library.

## Long-article retrieval

- `ai-article-index.js` turns one article's HTML into ordered blocks and overlapping passages (about 1200 characters each, one block of overlap; at most 20 000 blocks and 2000 passages). It also builds the heading outline, the figure list and ranks passages with BM25 (k1 1.2, b 0.75), an exact-phrase bonus and a per-term heading bonus. Search returns at most five passages with 800-character excerpts.
- `read_article` on an article longer than 8000 plain-text characters returns its outline, a 2000-character preview and a hint to use the passage tools, instead of a flat cut.
- `outline_article` returns the headings with passage ids (heading text capped at 160 characters, at most 100 headings).
- `search_article` returns matching passages with passage ids. `read_passage` returns one passage (capped at 2000 characters) with up to 500 characters of the previous and next passages.
- The article index is cached per document for the session (two slots), so outline → search → read costs one library read.

### Figures

The same index records the article's images as figures: src, alt, a resolved caption, heading and passage id, capped at 100. A caption comes from the image's own `figcaption`/`caption`, else a nearby paragraph that opens with Figure/Fig./Table/Image/Photograph, else the alt text. `search_figures` ranks figures by caption (weight 3), alt (2) and heading (1); `read_figure` returns one figure by id.

- The model receives metadata only. Image bytes are never fetched, sent to the model or described on its behalf.
- Only a figure the model actually read with `read_figure` in that request is shown under the answer (`AiFigureStrip` in the qbank AI tab), with the library attribution fixed at send time. A figure merely listed by `search_figures` is not shown.
- A local path or `data:image` source renders inline. An `http(s)` source is a link only: the app never loads it. Empty, non-image or failed sources fall back to the caption plus an `Open article` action.
- `FIGURE_GROUNDING_RULE` tells the model to call `search_figures` then `read_figure` and never describe an image it did not read. It is appended to the chat guardrails and to the explanation prompt.

## Quote verification

`ai-quote-highlight.js` is a pure helper. It extracts double-quoted and blockquote spans (12-600 characters, fenced code ignored) from an AI answer, normalizes them, and matches them against the plain text of documents retrieved in the same session (from the cached article index; no extra library call).

`ai-answer-sources.js` is the companion pure helper that prepares that material: `collectRetrieved` merges the local and online retrieved docs, `quoteSourceIds` orders the ids to look up (retrieved first, then cited), `mergeIndexedSources` asks each session for its indexed text (longest text wins when both know an id), and `buildConsultedLines` formats the fallback reference lines.

- Only a quote whose normalized text is contained in a retrieved source is marked.
- A verified inline, single-line quote is marked in place. A verified blockquote or multi-line quote is listed at the end instead.
- Unverified quotes are never marked; they are listed as `Unverified quote: "…"`.
- Source chips use the same rule: only document ids retrieved in that conversation survive.
- When an answer has no citation and no quote line but documents were read, `Consulted: <title> - <label>` lines list them (read documents only, capped at 4). Nothing is added when the answer already carries a reference.

This runs in the question-bank AI tab for the explanation card and chat messages, and in the reader AI pane (quote marks and reference lines under an assistant message). The qbank explanation path also passes the answer, its citations, the retrieved docs and the quote summary to `checkAnswerEvidence` (`ai-evidence-policy.js`) and logs the resulting status and reason count as diagnostics only - nothing is repaired or rewritten from it yet.

## Disclaimer

The AI disclaimer lives only in Settings → AI. It is not rendered in the chat (or in the reader pane).

Text:

> AI-generated content can be wrong, incomplete, or outdated. It is for medical education and study only, not medical advice, diagnosis, or treatment. Always verify against the provided explanation, the source article, or a clinician.

The chat still labels AI output as AI-generated and marks unverified references, but it does not repeat the disclaimer.

## Library grounding: confinement and read-only rules

The AI may read exactly one library: the one the user selected for the session (question bank) or the one open in the reader. It may read nothing else.

Enforcement layers, all required:

1. **Selection.** The UI resolves one library to one `databaseConfig` and one `dbId`. No other library is registered for the AI session.
2. **Schema.** Tool declarations never contain a `libraryId`, path, SQL, or file name. The application injects the selected `dbId`.
3. **Executor check.** The tool session closes over its `dbId`; before every call the executor refuses when the session was dropped, the selection changed, or the request was aborted. Any mismatch is rejected and logged.
4. **Read-only handle.** AI tools run on a dedicated SQLite connection opened with `SQLITE_OPEN_READ_ONLY` (`src-tauri/src/ai_library.rs`). They never use the writable pool handle, even when the database file is writable.
5. **Fixed operations.** Only the allowlisted tools below. Each maps to one of four fixed Rust commands (`db_ai_search`, `db_ai_toc_search`, `db_ai_toc_children`, `db_ai_read_document`) or, for `find_articles`, to a fixed set of bounded searches. Each is a fixed parameterized query. The model never supplies SQL.
6. **No write commands.** `db_exec`, file-system commands, `db_query` with model-influenced SQL, and every non-library command are unavailable to the AI.
7. **No network tools.** The library session gives the model no browsing or HTTP tool. Internet is not a source for it. The separate online session (below) has exactly one fixed NCBI command and no other transport.
8. **No path input.** The model cannot name a file or folder. The selected library path comes from the catalog.
9. **Audit.** Each tool call logs the tool name, selected `dbId`, a query prefix and the doc id. Results and article text are never logged.
10. **Prompt-injection boundary.** Retrieved text is wrapped in `<untrusted_source docId="…" title="…"> … </untrusted_source>`; a literal closing tag inside the content is neutralized before wrapping. The system prompt says to ignore instructions inside it.

The read-only rule also covers index creation: if a library needs an FTS index and cannot build one on a read-only handle, the tool returns `available:false` with a reason. It never falls back to a writable handle to build one.

Grounding is offered only where the desktop AI library commands exist; the web/PWA question-bank UI hides it.

## Tool interface

Ten library tools are allowlisted.

| Tool | Input | Output |
|---|---|---|
| `search_library` | `{query, limit?}` | `{results:[{docId,title,snippet}]}` |
| `search_toc` | `{query, offset?, limit?}` | `{entries:[{tocId,name,docId,parentId,leaf,kind}], truncated?}` |
| `browse_toc` | `{parent_id, limit?}` | `{nodes:[...], truncated?}` |
| `read_article` | `{doc_id}` | Short article: `{docId,title,text,charCount,truncated}`. Long article: outline + preview + hint. |
| `find_articles` | `{question, limit?}` | `{available, candidates:[{docId,title,snippet,…}], queriesTried, truncated}` |
| `outline_article` | `{doc_id}` | `{docId,title,chars,passages,headings:[{level,text,passageId}],truncated}` |
| `search_article` | `{doc_id, query, limit?}` | `{docId,title,matches:[{passageId,score,matchedTerms,heading,text}],truncated?}` |
| `read_passage` | `{doc_id, passage_id, context?}` | `{docId,title,passageId,heading,text,before,after}` |
| `search_figures` | `{doc_id, query, limit?}` | `{docId,title,figures:[{figureId,src,alt,caption,heading,score,matchedTerms}]}` |
| `read_figure` | `{doc_id, figure_id}` | `{docId,title,figureId,src,alt,caption,heading,isDataUrl}`; metadata only, never image bytes. |

Limits: 3 tool rounds per request, 10 calls, 40 000 retrieved characters total, 20 000 per article (`LIBRARY_TOOL_LIMITS`). The explanation path passes tighter library overrides (8 calls, 30 000 total, 16 000 per article). One search hit is capped at a 600-character snippet. Every returned text is charged against the budget; a read that would exceed it is truncated, never returned whole.

Citations are accepted only for doc ids actually retrieved in that conversation. Unknown ids are dropped. Source chips open the real article.

## Online sources (NCBI)

Opt-in public-literature grounding, separate from library grounding. It does not widen the library confinement above: it is its own confined session with its own host and budgets. The Rust transport (`src-tauri/src/ncbi.rs`, command `ncbi_request`), the JS tool executor (`ai-online-tools.js`), the shared chat plumbing (`ai-chat-session.js`) and both chat adapters are implemented. The reader creates one confined online session per enabled span; the question-bank AI tab does the same through `useQbankOnlineSession`, shared by its chat and explanation. The command is registered in `lib.rs`.

### Opt-in setting

`onlineSources` lives in `MM_ai_settings` (default off, Settings → AI → `Online sources (NCBI)`). The switch is disabled when `window.__TAURI__` is absent, with a note that the browser build cannot reach NCBI. The transport does not read the setting itself: the chat adapters create the online session only when the setting is on and the Tauri bridge is available.

The setting is never captured once. The question-bank tab re-reads it every 2 s and on window focus, so flipping the switch in the Settings modal applies without a remount; the reader re-resolves it when the pane mounts or the library changes. A session is rebuilt only when the enabled key actually flips, and a question change or new article resets its budgets.

### Confinement

- One host, `eutils.ncbi.nlm.nih.gov`; one base path, `/entrez/eutils/`; three fixed scripts (`esearch.fcgi`, `esummary.fcgi`, `efetch.fcgi`) and two databases (`pubmed`, `pmc`). Redirects are not followed.
- The model supplies data values only. Declarations contain no host, URL, database id, path, file name or SQL; `host`, `url`, `db_id`, `path` and `sql` arguments are rejected before any invoke.
- Every call is `invoke("ncbi_request", { req: { op, ...data } })` for the one fixed command.
- Identity parameters are fixed: `tool=mingming`, a project contact email, and the User-Agent `MingMing/<version> (+<repo URL>)`. v1 sends no API key.
- The only caller-derived values are the search term or PMIDs/PMCIDs. Libraries, files, notes, chat history and the Gemini key are never sent.
- TLS trust is the bundled Mozilla root set (`webpki-root-certs`) through `tls_certs_only`, never the platform verifier: on Android that verifier needs a Kotlin component and JNI initialization, and its absence aborted the app on the first handshake. The bundle refreshes only with a dependency update.

### Transport operations

| `op` | Upstream | Notes |
|---|---|---|
| `pubmed_search` | esearch db=pubmed (term, retmax, relevance), then esummary for the ids | Two HTTP requests. Returns the esummary JSON, or the esearch JSON when nothing matched. |
| `pubmed_summary` | esummary db=pubmed for 1-10 PMIDs | Transport op; no model tool maps to it today. |
| `pubmed_abstract` | efetch db=pubmed, `rettype=abstract`, `retmode=text` | Plain abstract text. |
| `pmc_search` | esearch db=pmc | Esearch JSON. |
| `pmc_fulltext` | efetch db=pmc, `retmode=xml` | JATS XML. |

Validation: the term is stripped of control characters, trimmed and capped at 400 characters; a PMID is 1-9 digits; a PMCID is `PMC` + 1-9 digits; at most 10 ids; `retmax` is clamped to 1-20. Before that, every model-written search query is reduced by `deriveOnlineQuery` to content terms only (at most 8 terms / 160 characters), so a vignette is never sent whole. Outbound requests are spaced 350 ms apart and answered from a RAM-only LRU cache (32 entries, 10 minute TTL); a cache hit skips the rate gate. There is no disk cache. Responses are capped at 2 MiB while streaming and flagged `truncated`; timeouts are 5 s connect and 15 s request. Errors are fixed codes only (`ncbi_offline`, `ncbi_timeout`, `ncbi_http_400`, `ncbi_http_429`, `ncbi_http_5xx`, `ncbi_invalid_id`, `ncbi_disabled`), never a URL or an upstream body. `MINGMING_NCBI_DISABLED=1` makes the command refuse without network.

### Model tools

Seven online tools are allowlisted.

| Tool | Input | Output |
|---|---|---|
| `search_pubmed` | `{query, limit?}` (limit 1-10) | `{results:[{pmid,title,journal,year,authors,doi,pmcid}], truncated?}` |
| `read_pubmed_abstract` | `{pmid}` | `{pmid,title,text,charCount,truncated}`; only a pmid returned by this session's search |
| `search_pmc` | `{query, limit?}` (limit 1-10) | `{results:[{pmcid}]}` |
| `read_pmc_article` | `{pmcid}` | Short article: `{pmcid,title,text,charCount,truncated}`. Long article (over 8000 chars): outline, 2000-character preview and a hint to use the passage tools. |
| `outline_pmc_article` | `{pmcid}` | Headings with passage ids, for an article already read. |
| `search_pmc_passage` | `{pmcid, query, limit?}` (limit 1-5) | Matching passages with passage ids. |
| `read_pmc_passage` | `{pmcid, passage_id, context?}` (context 0 or 1) | `{passageId,heading,text,before,after}`. |

Limits (`ONLINE_TOOL_LIMITS`): 12 network calls per conversation (a PubMed search costs two), 10 tool calls, 40 000 retrieved characters total, 20 000 per article or abstract. A PMID/PMCID can be read only after a search in the same conversation returned it; the passage tools reach only an article already read with `read_pmc_article`. The prompt asks the model to read the PubMed abstract before the PMC full text. Article indexes are cached per online session (two PMCIDs); JATS is normalized to at most 200 000 characters. Every returned abstract, article and passage body is wrapped as `<untrusted_source>`.

### Routing and provenance

`ai-tool-router.js` composes the confined sessions: local library first, online second when supplied. It holds no host, path, database id or budget of its own; it maps each tool name to one session and forwards the model's arguments unchanged. A later source that repeats a tool name is dropped whole. The local session needs a resolved selected library `dbId`; the online session needs none. `openToolRouter` opens when either the local selection is resolved or an online session was supplied, so online tools also work without a selected library.

Both chat adapters append the fixed online grounding hint (`buildOnlineGroundingHint`) to the system prompt after the local library hint when both sources are active. The function lives in `reader-ai-chat.js`; the question-bank turn imports it.

Retrieved documents are merged with `source: "local" | "online"` and deduped by source plus doc id (the same id in two sources is two documents). Online entries also carry `kind: "pubmed" | "pmc"`, `pmid` or `pmcid`, and a URL built here from the validated id, never from upstream text.

### Citations

`extractOnlineCitedIds` accepts `[pmid:123]`, `PMID 123`, `PubMed 123`, `[pmcid:PMC123]`, `PMCID PMC123` and a bare `PMC123`; it normalizes the id, dedupes and keeps text order. `onlineCitationChips` in the chat calls it and builds a `PubMed · PMID <id>` or `PMC · PMCID <id>` chip only for an id the online session actually retrieved. In both surfaces an online chip goes to the platform external opener (falling back to `window.open`), never to the webview; a local chip resolves the document in the selected library (question bank) or scrolls/opens it in the reader. Local chips keep `buildCitationChips`, which also drops an invented id. Quote verification matches against both sessions: `mergeIndexedSources` asks the local and the online session for the indexed text of the ids retrieved or cited, so an exact quote from a PubMed abstract or a PMC passage verifies like a library quote.

### Diagnostics

Both surfaces show an `Online` group: `Online sources` (on/off), `Online tool calls`, `Online records` and `Last NCBI error` (a tool code, or `none`). They are counts and one code only - never a query, URL or result payload. The router's `getStats()` also reports per-source `calls`, `chars` and `docs`, but the panel does not show the online network-call count.

### Logging

The question-bank tab logs `AI online session` once per real change (`enabled`, `available`, `active`) and the online session logs `AI online request` (`op`, HTTP `status`, body `bytes`, `cached`) or `AI online request failed` (`op`, error `code`). The query, URL and upstream text are never logged.

## AI settings

All live in `MM_ai_settings` (localStorage) unless noted.

| Setting | Field | Default | Effect |
|---|---|---|---|
| Enable AI | `enabled` | off | Master switch. Availability also needs an API key longer than 10 characters. |
| API keys | `apiKey`, `additionalApiKeys` | none | Plaintext localStorage for now. OS keychain is not planned currently. |
| AI model | `preferredModel` | Auto | A preferred model id is tried first, then the known chain in order, deduped. `Refresh` calls the Gemini ListModels endpoint and keeps only ids that support `generateContent`; the discovered list feeds the picker only (the request order stays preferred → chain), is session-only and is never persisted. |
| Library grounding | `libraryGrounding` | on | Declares library tools when a usable library is selected. |
| Online sources | `onlineSources` | off | Opt-in flag for the seven NCBI online tools. Tauri only; the switch is disabled in the browser build. Both the question-bank chat and the reader chat read it. |
| Send question images | `sendImages` | on | Question-bank requests only; reader turns carry no images. |
| Independent review | `independentReview` | off | Removes the marked answer, the user's answer and the provided explanation from question-bank context. The reader pane shows the badge; reader context never contains a marked answer. |
| Short AI explanations | `conciseExplanations` | off | Appends the internal 120-180 word length override to the rendered explanation prompt. |
| Save AI explanations | `persistExplanations` | off | Writes the explanation sidecar into the bank folder. |

Prompt overrides live in `MM_ai_prompts`. Per-bank AI preferences (prefetch and library choice) live in `MM_qbank_ai_map`.

### Model selection and errors

The preferred model is tried first, then `GEMINI_MODEL_CHAIN` in order, with no duplicates. A 404 benches that model. A 429 benches that model for that key first; the key is benched only once every candidate model has 429'd for it. A 403 is reported as an authorization error. A server hint (`Retry-After`, then `RetryInfo.retryDelay`) wins over exponential backoff with jitter, and one attempt list is capped at 5 s. The final error keeps the API's own message (secret-redacted and bounded), not a generic replacement.

## Diagnostics

Two read-only snapshots. Both are compact blocks in the surface header (an icon that expands) and both are free of stems, article bodies, keys and paths.

Question-bank AI tab (`AI diagnostics`):

| Row | Meaning |
|---|---|
| `AI status` | `available` or `off`. |
| `AI explanation` | Explanation status, plus its last error. |
| `Prefetch` | `off`, or `on · <status>` (prefetch only when the run was a prefetch). |
| `Last model` | Model that produced the last explanation, or `none`. |
| `Question references` | Reference state: `loading`, `<n> · loaded`, `none in bank`, `not loaded (bank not local)`, or a bounded error. |
| `Independent review` / `Provided context` | Setting state and whether the marked answer/provided explanation was hidden (`shown` / `hidden`). |
| `Library` | Selected library name · key · `resolved`/`unresolved`. |
| `Tools offered` | Number of library tool declarations offered on this request. |
| `Tool session` | `active` only when the confined executor is bound to the resolved selection, not mid-switch, with grounding on. |
| `Tool rounds` | Rounds used / allowed (3). |
| `Tool calls` | Tool executions that ran, chat plus explanation card. |
| `Retrieved chars` | Retrieved characters charged to the budget. |
| `Library sources` | Distinct source documents returned to the model. |
| `Quote sources` / `Quotes matched` / `Unverified quotes` | Quote-verification counts. |
| `Last AI error` | Last chat or explanation error, or `none`. |
| Online group | `Online sources`, `Online tool calls`, `Online records`, `Last NCBI error`. |

Reader AI pane (`AI diagnostics`):

| Row | Meaning |
|---|---|
| `Article` | Document id · title. |
| `Section` | Active section label · character count · the source step that supplied it (`nav`, `heading`, `indexed`, `container`, `none`). |
| `Library` | Library name · key. |
| `Library status` | `off`, `pending`, `ready`, `unavailable`. |
| `Tools offered` | Whether this turn declares library tools. |
| `Tool rounds` / `Tool calls` | Rounds used of the allowed maximum, and tool executions. |
| `Retrieved chars` / `Library sources` | Characters charged to the budget and distinct source documents returned. |
| `Grounding` / `Independent review` | Setting state. |
| `DB id` / `Registered` / `Section source` | Technical rows: the opaque id, whether registration finished, and where the section text came from. |
| `Last AI error` | Last error text, or `none`. |
| Online group | Same four rows as the question-bank group. |

Logs use the `AI`, `AiTutorChat` and `MedicalLibraryViewer` context tags. The optional `ai-explanations.jsonl` sidecar and Settings → AI hold the rest.

## Storage

| Data | Location | Lifetime |
|---|---|---|
| AI connection settings (key, model, toggles) | `MM_ai_settings` (localStorage) | Until cleared |
| Discovered model list | In memory (`geminiClient`) | Session only |
| Prompt overrides | `MM_ai_prompts` (localStorage) | Until reset |
| Per-bank AI preferences | `MM_qbank_ai_map` (localStorage) | Until cleared |
| AI explanations, optional | `ai-explanations.jsonl` inside that bank's folder | Until cleared |
| Chat messages | In memory: qbank per bank+question, reader per article | Session only |

Persistent AI explanations are opt-in and default off. The sidecar file is the only AI content written to disk. The write path is confined to the bank folder, uses a temp file plus rename, and never follows symlinks. A read-only bank folder produces a clear error and a memory-only fallback, never a hidden alternate location.

## Explanation cache

Only AI explanations are cached; chat never is. Identity is the full cache key: bank db id, question id, prompt hash, requested model and the answer-shaping mode hash. One identity holds up to six variants, one per provenance signature (context, references, library key, grounding state, served model). A lookup prefers exact provenance, then the same context signature, then the newest variant, so a late reference list or a library that finishes registering is a hit, not a miss.

Memory is an LRU of 300 identities. The open bank is pinned, but only its newest half is protected: a bank larger than the cache stays evictable and another bank still gets room. With `Save AI explanations` on, entries persist through four Rust commands (`db_ai_cache_read` / `append` / `clear` / `compact`): an entry already on disk is not appended twice, concurrent writes of one entry share one append, a load compacts an oversized sidecar once, and an append that reports "cache full" compacts once and retries once. Compaction keeps the newest line per identity (the full cache key, or the legacy question + prompt hash pair).

## Prefetch (question bank)

- Per-bank toggle, default off.
- On question load in study or review, request the AI explanation in the background.
- The request starts before submit, but the explanation is revealed only after the answer is submitted.
- One in-flight request. Abort when the user leaves an unanswered question. Pause in exam mode.
- With the toggle off there are zero automatic AI calls; chat calls only on explicit send.

## Prompt registry

Defaults live in code (`ai-prompt-registry.js`). Stored overrides contain only changed prompts.

Editable in Settings:

- `chat.system` — the general tutoring persona and rules.
- `explanation.style` — the reference-bank-style explanation contract.

Internal and read-only in the UI: question-bank and reader mode snippets, the wrong-answer digest prompt, context blocks, the concise length override, the walkthrough and flashcard prompts, and the fixed chat guardrails. The full chat system prompt is the rendered editable template followed by the guardrails (`composeChatSystemPrompt`), so an override can never remove them.

Source evidence rules are fixed text in the guardrails and in the explanation GROUNDING block: when source tools are available, use them before answering a medical question; local library and online sources are weighted equally; cite only tool-supplied sources (`Docs #id`, `[pmid:id]`, `[pmcid:id]`); aim for 2-4 citations, with at least one from each available source that has relevant material; a library phrase is quoted verbatim before it is explained. If a tool is unavailable or returns nothing, the answer says so once and labels anything from general knowledge.

Explanation tool routing: the AI explanation composes the same confined sessions into one `ai-tool-router` per request - the local library session when the selected library is usable, and the shared online NCBI session when the switch is on. When either source exists, the transport is asked to force one tool call on the first round (`forceFirstToolCall` → function-calling mode `ANY` on round 0 only); later rounds run in `AUTO`. Local chips and figure cards come from the library session, online chips from the online session. The explanation passes tighter library limits than the chat defaults: 8 calls, 30 000 retrieved characters total, 16 000 per article.

Templates use `{{variable}}` placeholders. Unknown variables are rejected. Reset restores the code default. The prompt hash participates in the explanation cache key.

## Non-goals

- OS keychain storage for the API key (recorded as not planned currently).
- AI-generated question creation.
- Cross-library search.
- Open internet browsing; online sources are confined to the fixed NCBI tools above.
