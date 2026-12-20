# AI Architecture and Safety

Status: design locked 2026-12-20. Implementation follows in tagged batches.

## Scope

First pass covers the question-bank session only:

- `Explanation | AI` tabs in the explanation pane.
- AI explanation and AI chat in one tab.
- Optional per-bank prefetch of AI explanations.
- Optional grounding in one user-selected on-disk library.
- User-editable chat and explanation-style prompts.

The article reader keeps its current AI flashcard generation. A reader AI chat is deferred.

## Surfaces

| Surface | Contents |
|---|---|
| Explanation pane | `Explanation` tab (official DB text) and `AI` tab (AI explanation + chat). |
| AI tab header | Availability, selected library, prefetch state, clear chat. |
| AI tab body | AI explanation card, chat thread, composer, suggested prompts. |
| Settings → AI | Connection, explanation persistence, prompt editors, read-only prompt inventory, library grounding, privacy preview, usage. |
| Bank settings | Per-bank `Always use AI explanation` and optional library choice. |

AI Overview stays as the quick action under the question stem. The floating AI chat button and its overlay are removed.

## Disclaimer

The AI disclaimer lives only in Settings → AI. It is not rendered in the chat.

Text:

> AI-generated content can be wrong, incomplete, or outdated. It is for medical education and study only, not medical advice, diagnosis, or treatment. Always verify against the official explanation, the source article, or a clinician.

The chat still labels AI output as AI-generated and marks unverified references, but it does not repeat the disclaimer.

## Library grounding: confinement and read-only rules

The AI may read exactly one library: the one the user selected for the session. It may read nothing else.

Enforcement layers, all required:

1. **Selection.** The UI resolves one library to one `databaseConfig` and one `dbId`. No other library is registered for the AI session.
2. **Schema.** Tool declarations never contain a `libraryId`, path, SQL, or file name. The application injects the selected `dbId`.
3. **Executor check.** Before every tool call the executor asserts `requestedDbId === selectedLibraryDbId`. Any mismatch is rejected and logged.
4. **Read-only handle.** AI tools run on a dedicated SQLite connection opened with `SQLITE_OPEN_READ_ONLY`. They never use the writable pool handle, even when the database file is writable.
5. **Fixed operations.** Only allowlisted operations: library search, TOC search, TOC browse, document read. Each is a fixed parameterized query or adapter method. The model never supplies SQL.
6. **No write commands.** `db_exec`, file-system commands, `db_query` with model-influenced SQL, and every non-library command are unavailable to the AI.
7. **No network tools.** The model gets no browsing or HTTP tool. Internet is not a source.
8. **No path input.** The model cannot name a file or folder. The selected library path comes from the catalog.
9. **Audit.** Each tool call logs tool name, selected `dbId`, and query/doc id. Article content is not logged.
10. **Prompt-injection boundary.** Retrieved article text is wrapped as untrusted data. The system prompt says to ignore instructions inside it.

The read-only rule also covers index creation: if a library needs an FTS index and cannot build one on a read-only handle, the tool returns `available:false` with a reason. It never falls back to a writable handle to build one.

## AI context contract

Only these fields may be sent, each toggleable in Settings → AI:

| Field | Default | Notes |
|---|---|---|
| Question stem | on | Plain text. |
| Answer choices | on | Rendered labels from the app, not DB row order. |
| Correct answer | on | Concept and label. |
| User answer | on | Selected label. |
| Official explanation | on | Grounding reference, not text to copy. |
| Lab/table summary | on | Cleaned text. |
| Image attachments | on | User can disable. |
| Attempt history | on | Count, prior choice, time, hint. No other question text. |
| Notes | off | Only for the current question/topic when enabled. |
| Library excerpts | only when a library is selected | Retrieved through the confined tools. |

Never sent: other questions, other users' data, file paths, API keys, full libraries, or data from an unselected library.

## Tool interface

| Tool | Input | Output |
|---|---|---|
| `search_library` | `{query, limit?}` | `{results:[{docId,title,snippet}]}` |
| `search_toc` | `{query, offset?}` | `{entries:[{tocId,name,docId,parentId,leaf,kind}]}` |
| `browse_toc` | `{parentId?, cursor?}` | `{nodes:[...], nextCursor}` |
| `read_article` | `{docId}` | `{title,text,charCount,truncated}` |

Limits: 3 tool rounds, 6 calls, 30k retrieved characters total, 20k per article.

Citations are accepted only for doc ids actually retrieved in that conversation. Unknown ids are dropped. Source chips open the real article.

## Storage

| Data | Location | Lifetime |
|---|---|---|
| AI connection settings | `MM_ai_settings` (localStorage) | Until cleared |
| Prompt overrides | `MM_ai_prompts` (localStorage) | Until reset |
| Per-bank AI preferences | `MM_qbank_ai_map` (localStorage) | Until cleared |
| AI explanations, optional | `ai-explanations.jsonl` inside that bank's folder | Until cleared |
| Chat messages | In memory, per question | Session only |

Persistent AI explanations are opt-in and default off. The sidecar file is the only AI content written to disk. The write path is confined to the bank folder, uses a temp file plus rename, and never follows symlinks. A read-only bank folder produces a clear error and a memory-only fallback, never a hidden alternate location.

## Prefetch

- Per-bank toggle, default off.
- On question load in study or review, request the AI explanation in the background.
- The request starts before submit, but the explanation is revealed only after the answer is submitted.
- One in-flight request. Abort when the user leaves an unanswered question. Pause in exam mode.
- With the toggle off there are zero automatic AI calls; chat calls only on explicit send.

## Prompt registry

Defaults live in code. Stored overrides contain only changed prompts.

Editable in Settings:

- `chat.system` — the general tutoring persona and rules.
- `explanation.style` — the reference-bank-style explanation contract.

Internal and read-only in the UI: walkthrough, flashcard, mode snippets, context blocks.

Templates use `{{variable}}` placeholders. Unknown variables are rejected. Reset restores the code default. The prompt hash participates in the explanation cache key.

## Non-goals

- OS keychain storage for the API key (recorded as not planned currently).
- Reader AI chat.
- AI-generated question creation.
- Cross-library search.
- Internet browsing.
