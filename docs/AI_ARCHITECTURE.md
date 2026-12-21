# AI Architecture and Safety

Status: implemented (2026-12). The design was locked 2026-12-20; this document describes the shipped state. Manual checks live in `docs/AI_VERIFICATION.md`.

## Scope

- Question-bank session: `Explanation | AI` tabs in the explanation pane, an AI explanation card, and AI chat.
- Article reader: an AI chat pane beside the article, with selection handoff and grounding in the open library.
- Optional grounding in one on-disk library, in both surfaces.
- Optional per-bank prefetch of AI explanations.
- User-editable chat and explanation-style prompts.
- The existing AI flashcard and walkthrough generation stays.

## Surfaces

| Surface | Contents |
|---|---|
| Explanation pane (qbank) | `Explanation` tab (official DB text) and `AI` tab (AI explanation + chat). |
| AI tab header | Availability, selected library + power switch, prefetch state, clear chat, saved-explanation trash. |
| AI tab body | AI explanation card, chat thread, composer, suggested prompts, collapsible AI diagnostics. |
| Reader AI pane | Chat beside the article: right-hand split, bottom sheet, or full-screen on mobile. |
| Reader selection toolbar | `Ask AI` pins the selection and opens the chat. |
| Results screen | Wrong-answer digest, one request per system group. |
| Settings → AI | Connection, model preference + Refresh, explanation persistence, prompt editors, read-only prompt inventory, library grounding, send images, independent review, concise explanations, privacy preview, disclaimer. |
| Bank settings | Per-bank `Always use AI explanation` and optional library choice. |

AI Overview stays as the quick action under the question stem. There is no floating AI chat overlay.

## Shared chat core

`ai-chat-session.js` (`useAiChatSession`) is the domain-neutral chat machine. It owns:

- one abortable send at a time, plus a request-generation and scope-id guard so a late reply cannot land under the next question or article;
- one confined library tool session per chat, opened only when the selection is registered and matches what the UI shows;
- citation chips, tool activity, per-send tool counters, and optional saved-history plumbing.

The transport trims history to 24 messages / 24 000 characters per request unless a caller overrides it (`MAX_CHAT_HISTORY_MESSAGES`, `MAX_CHAT_HISTORY_CHARS`).

A caller supplies its domain through a `turnAdapter`: `isReady()`, `readinessError()`, `buildTurn({messages, latestUserMessage})` → `{systemPrompt, images?, tools?, maxToolRounds?, historyOptions?}`, `suggestions()` and `citationMeta()`. `history` is optional (`load` / `save` / `clear`); without it the thread is RAM only.

Two wrappers:

- `qbank.js` `useAiTutorChat` — intent classifier, rolling tutoring memory, saved-walkthrough grounding, prompt assembly, and a per-bank, per-question history identity.
- `reader-ai-chat.js` `useReaderAiChat` — bounded article context, reader mode snippet, grounding hint, and per-article RAM history.

Shared presentational modules:

- `ai-markdown.js` renders model markdown (inline bold/italic/code, tables, lists, headings, blockquotes, code fences). Links keep only an `http(s)`/`mailto` scheme. Input is capped at 50 000 characters with a visible truncation marker.
- `ai-chat-ui.js` holds the message list, composer, citation chips and tool-activity line.
- `reader-ai-pane.js` is the reader shell (header, library chip, diagnostics, thread, composer). It owns only the draft text; the caller supplies the chat machine and every action.

## Reader AI chat

- **Gate:** the reader setting `AI chatbot`, default off, toggled from the reader top bar (also in reader settings). Turning it off closes the pane.
- **Layout:** on desktop with a content width of at least 680 px, a right-hand split column, resizable from 300 px to `min(640 px, 45% of content width)` and persisted as `MM_reader_settings.aiChatWidth` (default 380). Below 680 px it is a bottom sheet (`min(60vh, 560px)`). On mobile it is a full-screen dialog portal.
- **Selection handoff:** selecting article text offers `Ask AI`. It pins the selection, opens the chat, and shows a chip above the composer. Sending consumes the selection; closing the chat or changing the article clears it.
- **History:** per-article RAM only, a `Map` keyed by document id. Nothing is written to WebStorage or disk. The library is deliberately not part of the key, so registration completing never resets the thread.
- **Modes:** internal snippets (`reader-summarize`, `reader-explain-selection`, `reader-find-related`, `reader-define`, `reader-quiz`) are picked per turn from the message, the selection and the library state. There is no mode selector UI.
- **Grounding:** the chat is bound to the library open in the reader; no other library is reachable. When the chat opens, that library is registered through the app's local database service. The composer status is `off` (setting off), `pending` (registration not settled; send is blocked), `ready`, or `unavailable` (answers without library tools; retry offered). Only a locally imported library can register.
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
| Official explanation | on | Grounding reference, not text to copy. |
| Lab/table summary | on | Cleaned text. |
| Image attachments | on | Sent only when the request allows images. |
| Attempt history | on | Count, prior choice, time, hint. No other question text. |
| Notes | off | Only for the current question/topic when enabled. |
| Library excerpts | only when a library is selected | Retrieved through the confined tools. |

Never sent: other questions, other users' data, file paths, API keys, full libraries, or data from an unselected library.

## Long-article retrieval

- `ai-article-index.js` turns one article's HTML into ordered blocks and overlapping passages (about 1200 characters each, one block of overlap; at most 20 000 blocks and 2000 passages). It also builds the heading outline and ranks passages with BM25 (k1 1.2, b 0.75), an exact-phrase bonus and a per-term heading bonus. Search returns at most five passages with 800-character excerpts.
- `read_article` on an article longer than 8000 plain-text characters returns its outline, a 2000-character preview and a hint to use the passage tools, instead of a flat cut.
- `outline_article` returns the headings with passage ids (heading text capped at 160 characters, at most 100 headings).
- `search_article` returns matching passages with passage ids. `read_passage` returns one passage (capped at 2000 characters) with up to 500 characters of the previous and next passages.
- The article index is cached per document for the session (two slots), so outline → search → read costs one library read.

## Quote verification

`ai-quote-highlight.js` is a pure helper. It extracts double-quoted and blockquote spans (12-600 characters, fenced code ignored) from an AI answer, normalizes them, and matches them against the plain text of documents retrieved in the same session (from the cached article index; no extra library call).

- Only a quote whose normalized text is contained in a retrieved source is marked.
- A verified inline, single-line quote is marked in place. A verified blockquote or multi-line quote is listed at the end instead.
- Unverified quotes are never marked; they are listed as `Unverified quote: "…"`.
- Source chips use the same rule: only document ids retrieved in that conversation survive.

This runs in the question-bank AI tab for the explanation card and chat messages. The reader pane renders citation chips but no quote marks.

## Disclaimer

The AI disclaimer lives only in Settings → AI. It is not rendered in the chat (or in the reader pane).

Text:

> AI-generated content can be wrong, incomplete, or outdated. It is for medical education and study only, not medical advice, diagnosis, or treatment. Always verify against the official explanation, the source article, or a clinician.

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
7. **No network tools.** The model gets no browsing or HTTP tool. Internet is not a source.
8. **No path input.** The model cannot name a file or folder. The selected library path comes from the catalog.
9. **Audit.** Each tool call logs the tool name, selected `dbId`, a query prefix and the doc id. Results and article text are never logged.
10. **Prompt-injection boundary.** Retrieved text is wrapped in `<untrusted_source docId="…" title="…"> … </untrusted_source>`; a literal closing tag inside the content is neutralized before wrapping. The system prompt says to ignore instructions inside it.

The read-only rule also covers index creation: if a library needs an FTS index and cannot build one on a read-only handle, the tool returns `available:false` with a reason. It never falls back to a writable handle to build one.

Grounding is offered only where the desktop AI library commands exist; the web/PWA question-bank UI hides it.

## Tool interface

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

Limits: 3 tool rounds per request, 6 calls, 30 000 retrieved characters total, 20 000 per article (`LIBRARY_TOOL_LIMITS`). Every returned text is charged against the budget; a read that would exceed it is truncated, never returned whole.

Citations are accepted only for doc ids actually retrieved in that conversation. Unknown ids are dropped. Source chips open the real article.

## AI settings

All live in `MM_ai_settings` (localStorage) unless noted.

| Setting | Field | Default | Effect |
|---|---|---|---|
| Enable AI | `enabled` | off | Master switch. Availability also needs an API key longer than 10 characters. |
| API keys | `apiKey`, `additionalApiKeys` | none | Plaintext localStorage for now. OS keychain is not planned currently. |
| AI model | `preferredModel` | Auto | A preferred model id is tried first, then the known chain. `Refresh` calls the Gemini ListModels endpoint and keeps only ids that support `generateContent`; the result is session-only and never persisted. |
| Library grounding | `libraryGrounding` | on | Declares library tools when a usable library is selected. |
| Send question images | `sendImages` | on | Question-bank requests only; reader turns carry no images. |
| Independent review | `independentReview` | off | Removes the marked correct answer, the user's answer and the official explanation from question-bank context. The reader pane shows the badge; reader context never contains an official answer. |
| Short AI explanations | `conciseExplanations` | off | Appends the internal 120-180 word length override to the rendered explanation prompt. |
| Save AI explanations | `persistExplanations` | off | Writes the explanation sidecar into the bank folder. |

Prompt overrides live in `MM_ai_prompts`. Per-bank AI preferences (prefetch and library choice) live in `MM_qbank_ai_map`.

## Diagnostics

Two read-only snapshots, both collapsible and both free of stems, article bodies, keys and paths.

Question-bank AI tab (`AI diagnostics` block):

| Row | Meaning |
|---|---|
| `References` / `References ready` | Count of references supplied by the bank (or `0 (bank has none for this question)`) and whether they finished loading. |
| `Library` | Selected library name · key · `resolved`/`unresolved` · `busy`. |
| `Tools declared` | Number of library tool declarations offered on this request. |
| `Tool calls` | Tool executions that ran, chat plus explanation card. |
| `Retrieved docs` | Distinct document ids returned to the model. |
| `Tool session` | `active` only when the confined executor is bound to the resolved selection, not mid-switch, with grounding on. |
| `Explanation` | AI explanation status, plus its last error. |
| `Prefetch` | `off`, or `on · <status>`. |
| `Independent review` / `Official context` | Setting state and whether the official answer/explanation was hidden. |
| `Last AI error` | Last chat or explanation error, or `none`. |

Reader AI pane (`AI diagnostics` details):

| Row | Meaning |
|---|---|
| `Article` | Document id · title. |
| `Section` | Active section label. |
| `Section chars` | Character count · the source step that supplied it (`nav`, `heading`, `indexed`, `container`, `none`). |
| `Library` / `DB id` | Library name · key, and whether a database id is present. |
| `Registered` | Whether that id finished registering. |
| `Library status` | `off`, `pending`, `ready`, `unavailable`. |
| `Grounding` / `Independent review` | Setting state. |
| `Tools declared` | Whether this turn declares library tools. |
| `Tool calls` / `Docs retrieved` | This send's tool executions and newly retrieved document ids. |
| `Last AI error` | Last error text, or none. |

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

Templates use `{{variable}}` placeholders. Unknown variables are rejected. Reset restores the code default. The prompt hash participates in the explanation cache key.

## Non-goals

- OS keychain storage for the API key (recorded as not planned currently).
- AI-generated question creation.
- Cross-library search.
- Internet browsing.
