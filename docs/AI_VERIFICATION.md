# AI Manual Verification

Status: manual checklist. Use it for the paths source-level tests cannot prove (no live model, no
question-bank session, no Tauri DB bridge). Run in a real `tauri:dev` window unless a case says
otherwise. Record the diagnostic row or log line, not just "it failed".

## Setup

1. `npm run tauri:dev` (Linux flicker is an upstream WebKitGTK issue: retry with
   `WEBKIT_DISABLE_DMABUF_RENDERER=1` before filing it as an app bug).
2. Settings → AI: paste a Gemini key, Save. The field is write-only; it should read `Configured`.
3. Install one question bank and one library (ZIP import).
4. Open a session in the bank, answer one question, open the `Explanation | AI` tabs.
5. Keep devtools open: the logger prints with the `AI` / `AiTutorChat` context tags.
6. For library cases, select the library in the AI tab composer and leave the power switch on.

## Test cases

Rows whose ID ends in `(PENDING)` were written from source inspection and have not been run in a live window yet.

| ID | Setup | Action | Expected | Capture on failure |
|---|---|---|---|---|
| CFG-01 | Settings → AI | Paste a key, Save | Button flashes `Saved ✓`; placeholder becomes `Configured`; key badge shows `1 key active`; AI tab header dot turns green | Screenshot; `MM_ai_settings` has no key in the error |
| CFG-02 | One saved key | Clear key | Field empties, `Configured` gone, `Enable AI` turns off when no additional key remains; AI tab shows the `AI Not Configured` setup card | Screenshot; AI tab error text |
| CFG-03 | Settings → AI | Pick a model, reload | Selection persists; `Auto (recommended)` is the default; an unknown stored value falls back to Auto | `MM_ai_settings.preferredModel` |
| CFG-04 | Settings → AI → Chat system prompt | Change text, Save | `Modified` badge; Save writes `MM_ai_prompts`; a removed required variable or unknown `{{var}}` shows an error and disables Save | Validation error list; `MM_ai_prompts` |
| CFG-05 | Modified prompt | Reset, then Save | Reset only loads the default into the editor; Save removes the stored override and the badge returns to `Default` | `MM_ai_prompts` after each step |
| EXP-01 | Key saved, answered question | Open AI tab → Generate | `AI Explanation` card renders Markdown; `AI-generated` label; Copy and Regenerate present | `AI explanation ready { questionId, chars, toolRounds, citations }` |
| EXP-02 | Same | Generate until the output cap is hit | `Truncated` badge next to the title; the answer is flagged, never silently accepted | Badge screenshot; `AI explanation ready` log (`chars` near the cap) |
| EXP-03 | Bad key (11+ chars) or offline | Generate | Inline error + `Retry`; card does not stay on "Generating…" | `AI explanation failed { questionId, message }` |
| REF-01 | Question whose bank supplies references | Generate | Diagnostics `Question references` > 0; the references section keeps supplied titles/links unchanged | `Question references` row; `Failed to read question references` |
| REF-02 | Question from a bank with no reference data | Generate | Diagnostics `Question references` reads `none in bank`; prompt still renders | Same row; `Failed to read question references` |
| IND-01 | Settings → AI → Independent review On | Answer, generate, send one chat turn | Card shows `Independent review` badge; hint says official answer and explanation are hidden; diagnostics `Independent review on` + `Official context hidden`; AI does not name the stored answer | Diagnostics rows; screenshot |
| IND-02 | Independent review Off | Repeat | No badge/hint; diagnostics `Independent review off` + `Official context shown`; AI can use the official explanation | Diagnostics rows |
| LIB-01 | Library installed | Select it in the AI composer | Select shows the name; diagnostics `Library` has name · key · `resolved`; `Tools offered` > 0; `Tool session active` | `AI library tool session created { dbId }`; diagnostics |
| LIB-02 | Same | Press the power switch off | Selection clears to `No library`; `Tools offered 0`; `Tool session inactive`; no library request is sent | Diagnostics rows |
| LIB-03 | Saved library then removed/renamed on disk (or point `MM_qbank_ai_map.libraryKey` at a bogus id) | Reopen the AI tab | Message `Saved library "<key>" is not installed. Choose another library.`; no silent fallback to another library | Screenshot; `MM_qbank_ai_map` |
| TOOL-01 | Library selected, grounding on | Ask a question that needs the library | Activity line `Finding articles...` → `Found N candidate articles`, then `Reading article...` → `Article read`; diagnostics `Tool calls` > 0 and `Library sources` > 0 | `AI library tool call { tool, dbId, query, docId }`; diagnostics counts |
| TOOL-02 | After TOOL-01 | Inspect Sources chips, click one | Chip label `title · Docs #id`; title names the library and provenance; click opens that article in the library viewer | Screenshot; console error `Library changed; reopen the source` |
| ONL-01 | Settings → AI | Inspect Online sources (NCBI) | Off by default; toggling writes `MM_ai_settings.onlineSources` and survives reload; in the web/PWA build the switch is disabled with the note that the browser build cannot reach NCBI | Screenshot; `MM_ai_settings` |
| ONL-02 | Tauri, key saved, Online sources On, reader AI chat or qbank AI tab open | Ask for a PubMed topic, read one abstract, click the online chip | `search_pubmed` lists articles; `read_pubmed_abstract` returns untrusted-wrapped text; the chip reads `PubMed · PMID <id>` and opens the PubMed page externally | AI tool call logs; diagnostics `Online tool calls` / `Online records`; request to `eutils.ncbi.nlm.nih.gov` |
| ONL-03 | Same, an open-access PMC article | Ask for detail from a PMC full text | `search_pmc` → `read_pmc_article` → outline/search/read passage; the cached article index serves the passage tools without a second HTTP request | Same; count requests (max 4 network calls per chat) |
| ONL-04 | Tauri devtools, fresh app start | `await window.__TAURI__.core.invoke("ncbi_request", { req: { op: "pubmed_search", term: "heart failure", retmax: 5 } })` twice, then a different req | First answer `cached:false`; the repeat `cached:true` with no HTTP request; two consecutive real requests stay at least 350 ms apart | Response JSON (`status`, `cached`, `truncated`); devtools network timing |
| ONL-05 | `npm run dev` (web/PWA) | Open Settings → AI | The Online sources row is visible but disabled with the browser-build note; the app has no NCBI request path | Screenshot |
| PF-01 | AI tab Auto (sparkle) On, study mode | Open an unanswered question | Prefetch starts before submit but the explanation is not revealed until the answer is submitted | `AI explanation prefetch { questionId, references, library }` |
| PF-02 | Auto Off | Open an unanswered question | No prefetch request, no explanation card work; diagnostics `Prefetch off`; no network call until Generate or Send | `AI explanation prefetch skipped { reason: "disabled" }` |
| PF-03 | Auto On, exam mode | Open a question | No prefetch; exam mode pauses automatic AI | `AI explanation prefetch skipped { reason }`; devtools network |
| PF-04 | PF-01 ran | Submit the answer, open AI tab | Prefetched explanation appears without a second call; Regenerate forces a new one | `AI explanation cache hit` (then `AI explanation ready` on regenerate) |
| PST-01 | Settings → AI → Save AI explanations On | Generate, inspect the bank folder, restart, reopen | `<bank folder>/ai-explanations.jsonl` exists with one JSON line per entry; reopen is a cache hit; trash button appears in the AI tab header | File listing + one line (no article text); `AI explanation cache hit` |
| PST-02 | Persistence Off (file left from PST-01) | Generate, then turn persistence On and press Clear saved | No file written while off; Clear saved deletes the sidecar (or reports why not) and the next load is not a cache hit | File listing; clear result (`removed` / `error`) |
| BK-01 | Prompt override + per-bank AI map set | Export backup, inspect JSON | `aiPrompts` and `qbankAiMap` present; no `apiKey`, no `MM_ai_settings` | `Data exported successfully`; grep the file for `apiKey` |
| BK-02 | Backup that contains `MM_ai_settings` | Import it | Stored key is unchanged; secret store refused | `Backup import: refused a secret AI store { key }` |
| RS-01 | Key, prompt override, per-bank map set | Reset Progress, confirm, reload | Progress gone; `MM_ai_settings`, `MM_ai_prompts`, `MM_qbank_ai_map` still present; AI still configured | localStorage listing after reload |
| RD-01 | Reader AI chat | Open an article, open the AI pane, send one prompt | Right-hand split above 680px (sheet below, fullscreen on mobile); tools declared once the library is registered; the answer cites only documents retrieved in that chat | `AI reader library { id, registered, grounding }`; `AI reader turn { library, tools, sectionChars }`; `AI chat send { library, tools, scopeId }` |
| MOB-01 | Android build | Focus the composer with the soft keyboard open | Composer and send button stay visible above the keyboard; typing works; Enter sends, Shift+Enter inserts a newline | Screenshot; `AI chat failed { message, code }` |
| MOB-02 | Android build | Tap the library select | Native picker opens; choosing a library registers it; send stays disabled while it is busy | Screenshot; diagnostics `Library … busy` |
| MOB-03 | Android build | Long-press an AI answer, then a chip | Native selection/copy works on the text; chips and buttons still respond to tap, no stuck context menu | Screenshot |
| FIG-01 (PENDING) | Library article with a captioned figure, library selected, grounding on | Ask a question about the figure | `search_figures` → `read_figure` in the activity; only the figure actually read appears under the answer; a `data:`/local image renders inline; an `http(s)` figure is a link only and no request goes to that host; a `search_figures`-only turn shows no card | Screenshot; activity labels; devtools network (no remote image fetch); `AI library tool call { tool, dbId, query, docId }` |
| ONL-06 (PENDING) | Tauri, qbank AI tab open, Online sources off | Turn Online sources on in the Settings modal and close it, then turn it off | Within 2 s or on window focus the online session appears; `AI online session { enabled: true, available: true, active: true }` logs once; off logs the inactive state and drops the online tools; the local library session is untouched | Console lines; diagnostics Online rows |
| ONL-07 (PENDING) | Online sources on, qbank AI tab | Ask a PubMed topic, read an abstract, click the online chip; then click a local library chip | `AI online request { op, status, bytes, cached }` lines never contain the query; Online rows count calls/records; the online chip opens the PubMed page externally; the local chip opens the library viewer | Console lines; screenshot; chip target |
| UI-01 (PENDING) | AI tab, key saved | Send a message, press Stop while it runs, then send again | One control in the field swaps Send ↔ Stop; stopping ends the request with no error card and no half-written assistant bubble; a second send works | Screenshot before/after; console lines |
| CFG-06 (PENDING) | Settings → AI | Press Refresh models, note the list, reload the app | The list fills from ListModels; after reload it is back to the known chain (session-only); a bad key shows the short authorization error, not a raw dump | Screenshot; `MM_ai_settings.preferredModel` |
| IND-03 (PENDING) | Reader AI pane | Toggle Independent review on, send one turn, toggle it off | The header badge shows only when on; the setting applies without reopening the reader; reader context never contains an official answer either way | Screenshot; diagnostics `Independent review` |
| CON-01 (PENDING) | Answered question, Short AI explanations off then on | Generate an explanation each way | On: 120-180 words with the section order kept (rationale, one clause per distractor, objective, references). Off: the standard length. No prompt text appears in diagnostics | Word count; screenshot |
| EVID-01 (PENDING) | Tauri, library selected, Online sources on, qbank AI tab | Ask one clinical question both sources can answer | The answer cites at least one local (`Docs #id`) and one online (`[pmid:id]` / `[pmcid:id]`) source; every chip maps to an id retrieved in that conversation; no invented id; the explanation GROUNDING block shows the same rule | Tool-call log; chips; diagnostics counts |
| EVID-02 (PENDING) | Same, but Online sources off (then library power off) | Repeat the question | With one source available the answer uses it and does not claim the other; when nothing relevant is found it says so once and labels the general-knowledge answer | Tool-call log; screenshot |
| EVID-03 (PENDING) | Independent review on, both sources available | Generate an explanation | The answer is verified against retrieved sources before it concludes; no official answer/explanation is named | Diagnostics `Independent review` / `Official context`; tool-call log |
| EVID-04 (PENDING) | Tauri, library selected and/or Online sources on | Generate an explanation | With any source available the first model round is a tool call (forced), never a bare answer; later rounds are normal; local and online tools are both offered when both are enabled | Tool-call log (`AI library tool call`, `AI online request`); diagnostics `Tool rounds` |
| QVER-01 (PENDING) | Tauri, Online sources on, qbank AI tab, library not selected | Ask a question that retrieves PubMed/PMC material | An exact quote from an online abstract or passage is marked (or listed), never left unmatched because the doc is online; `AI quotes` shows `sources` > 0 | `AI quotes { sources, matched, unverified }`; screenshot |
| QVER-02 (PENDING) | Same run, the model writes no `[pmid:]` / `Docs #` marker | Generate an explanation | Under the answer, `Consulted: <title> - PubMed PMID <id>` (or `Docs #id`) lines list the read documents, at most 4; nothing is added when a citation or quote line exists | Screenshot; `AI explanation ready { evidence, evidenceReasons }` |
| QVER-03 (PENDING) | Reader AI pane, library selected | Ask a question and read one article | Verified quotes are marked inline, unverified ones listed, and consulted lines appear when uncited - same render model as the qbank tab | Screenshot; console lines |
| DIG-01 (PENDING) | Results screen, missed questions, digest generated | Inspect the card, press Save to notes, open the notebook | One heading; groups are collapsible with count chips; Copy copies the text; Save to notes writes one escaped HTML note with h2 per system and labelled clue/trap/rule items; no raw JSON | Screenshot; notebook entry |
| DIG-02 (PENDING) | Settings → AI → Save AI digests to notes On | Generate a digest, then re-render the results screen | Exactly one note is saved when the run finishes (no toast, footer says Saved to notes); no duplicate on re-render; nothing is saved for an aborted or all-failed run | Notebook count; screenshot |
| LIBSUG-01 (PENDING) | Tauri, library selected, question open | Open the in-session Library window | A "Suggested for this question" section lists related articles with matched terms; opening one shows that article; an empty search keeps TOC browsing usable; the modal sits above the session top bar | Screenshot; console lines |
| FLASH-01 (PENDING) | Results screen with missed questions | Create flashcards from the misses | At most 20 cards; front tests the missed concept, back has the bold answer + discriminator + pitfall; only b/i/br/ul/li survive; tags AI, Missed, system, session date; cards open from the Flashcards tab | Screenshot; created card list |
| FLASH-02 (PENDING) | Missed-card batch running | Leave the results screen and come back; stop one card's request mid-run | One progress display; a verbose step log (current question label, step, per-card errors); the run continues while away and re-attaches without a second run; Stop works from the re-attached view; one failed card is marked and the batch continues; the summary reports saved/failed/skipped | Screenshots before/after; run log entries; request count |
| REC-01 (PENDING) | Tauri, results screen with missed questions, a library chosen for the bank | Finish a session and inspect Study Recommendations | Only missed/omitted questions feed it; titles are hardened and deduped; matches come from the per-bank library (AI map first, reference library fallback - the log names the key and source); each item opens the exact matched docId; unmatched titles are not listed; the empty state is quiet and the TOC still works | Console line with libraryKey + source; screenshot; opened article |
| REC-02 (PENDING) | Same, recommendations shown | Press AI picks, then Stop | One abortable AI request ranks the already-matched items and badges the picks; the input carries no ids, marked answer or correct answer; an error shows inline; Stop clears the state; no new library session is created | Screenshot; console lines |
| A11Y-01 (PENDING) | Settings → AI | Keyboard and screen reader pass | Enable-AI switch is named; the key input is tied to its label; the eye button announces Show/Hide; model row wraps on a phone width; the three subsections exist; each row toggles from its label | Screenshot; accessibility tree |
| A11Y-02 (PENDING) | Reader AI pane, sheet and fullscreen modes | Open the chat, press Tab repeatedly, press Escape | Focus moves to the composer, Tab stays inside the dialog, Escape closes, focus returns to the opener; opening a citation closes the chat first and reveals the article | Screenshot; focus order |
| MOD-01 (PENDING) | Phone width (< 768 px) | Open the in-session library window | It opens maximized; the TOC is a toggleable overlay below 640 px; resizing back to desktop restores the floating window; no 300 px-wide column | Screenshot |
| IME-01 (PENDING) | AI tab composer, a CJK input method | Type with the IME open and press Enter to commit | Enter while composing never sends the message; Enter after commit sends | Screenshot; console |

## Glossary

- **Tools declared / Tools offered** — how many library tool declarations were offered to the model
  on this request (`buildLibraryToolDeclarations()`). `0` when grounding is off, no library is
  selected, or the selection is still registering. Online declarations are counted separately in the
  Online group.
- **Tool calls** — how many tool executions actually ran in the request (chat send plus explanation
  card are summed in the panel). Bounded by the session budget.
- **Retrieved docs / Library sources** — distinct document ids the confined tool session returned in
  this request. Source chips are filtered against this list; an id the model invented is dropped.
- **Tool session** — the confined, read-only executor bound to one selected library's `dbId`. It is
  `active` only when the resolved library matches the one the select shows, it is not mid-switch, and
  Settings → AI → Library grounding is on.
- **Online session** — the confined NCBI executor (`ai-online-tools.js`) over the fixed
  `ncbi_request` command. It has no database id, and its retrieved docs carry `source: online`.
- Where diagnostics lives: the compact **AI diagnostics** block in the header of both the AI tab and
  the reader pane (counts and state only, never a stem, article body, or key), the devtools console
  via `logger` (`AI`, `AiTutorChat` contexts), the optional `ai-explanations.jsonl` sidecar, and
  Settings → AI for the stored configuration.

## Known environment limits

- Playwright can drive `http://localhost:5123` (web/PWA) but **cannot drive the Tauri WebView**.
  Tauri-only paths (`mingming-local://`, native DB open, question-bank sessions) need a real
  `tauri:dev` run.
- In the web/PWA build library grounding is hidden on purpose: the read-only AI library commands
  exist only in the desktop runtime.
- Online sources are Tauri-only; the web/PWA build disables the switch. Both the question-bank AI
  tab and the reader chat can pass an online session, so ONL-02 and ONL-03 run in either surface.
- v1 sends no NCBI API key: the local gate spaces requests 350 ms apart and a RAM-only cache answers
  repeats.
- The API key lives in localStorage (`MM_ai_settings`) **by design** for now. OS keychain storage is
  not planned currently; never copy the key into a report, log, screenshot, or backup.
- A question-bank session needs the Tauri DB bridge, so browser-based verification can only cover
  settings, prompts, and the setup state.

## Pass criteria

- Config: key, model, and prompt changes persist across reload and never appear in a backup.
- Explanation: ready, truncated, and error are visually distinct and each is logged.
- References: the count matches the bank and a `0` is stated explicitly, never blank.
- Independent review: while On, no correct answer or official explanation reaches the AI context.
- Library: only the selected library is reachable; power off means zero tools declared.
- Online (both surfaces): off unless enabled; only `eutils.ncbi.nlm.nih.gov` is contacted; no library,
  file, note, chat or API-key content leaves; every online chip maps to an id retrieved in that
  conversation; no query appears in a log line.
- Figures: only a figure read with `read_figure` is shown; a remote figure is a link, never a fetch;
  no image bytes reach the model.
- Composer: one control in the field sends and stops; stopping ends the request cleanly and a second
  send works.
- Models: a preferred model goes first, a per-model 429 does not bench the key until every model
  fails, and the surfaced error keeps the API's own message.
- Cache: a changed reference list, grounding state or library is a provenance hit, not a miss; the
  sidecar is deduped and bounded, and chat is never stored.
- Tools: every source chip maps to a document retrieved in that same conversation.
- Evidence: when source tools are available the answer cites tool-supplied sources, local and online weighted equally; a source with no relevant material is not faked.
- Prefetch: zero automatic calls unless Auto is On in study/review mode.
- Persistence: the sidecar exists only when opted in, only in the bank folder, and Clear saved removes it.
- Backup/reset: the key is never exported or imported; Reset Progress keeps all three AI stores.
- Reader chat: right-hand split above 680px, sheet below, fullscreen on mobile; history per article in RAM only.
- Quotes: a verified quote is marked only against text retrieved in that conversation, online sources included; the consulted fallback lists read documents only and never when a reference exists.
- Digest notes: one note per digest, escaped well-formed HTML, saved once - manually or automatically when the setting is on.
- Mobile: composer usable with the keyboard open; native select and long-press behave.
