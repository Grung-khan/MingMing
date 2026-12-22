# Security Policy

## Supported versions

Only the latest release of MingMing receives security fixes. Older builds may
still work, but they are not supported.

## Reporting a vulnerability

Please **do not open a public issue** for a security problem.

Report it privately through GitHub's private vulnerability reporting:
go to the [Security tab](https://github.com/Grung-khan/MingMing/security) of this
repository and choose **Report a vulnerability**. Maintainers are notified and
can discuss the issue with you privately.

Include:

- The affected version and platform (Windows, Linux, Android, PWA).
- Steps to reproduce, or a proof of concept.
- The impact you believe the issue has.
- Any suggested fix.

You should get an acknowledgement from the maintainers after the report. Once a
fix is released, you will be credited if you want to be.

## Scope

MingMing runs entirely on the user's device. Its only network calls are:

- the optional Gemini AI feature (user-supplied API key);
- the startup GitHub Releases update check;
- optional NCBI online sources (**Settings → AI → Online sources (NCBI)**,
  off by default).

In scope: the app itself, the Rust backend, the database import/open paths, the
PWA/WASM database worker, and the release workflow.

## Online sources (NCBI)

Online sources are opt-in: the switch is off by default and disabled in the
browser build, which has no `ncbi_request` command. The transport itself is
`src-tauri/src/ncbi.rs` and does not read the setting; the question-bank AI tab
and the reader AI chat each create the online session only when the setting is
on and the Tauri bridge is available. The setting is re-read while a chat is
open: every 2 s and on window focus in the question bank, on mount and library
change in the reader.

- **Host.** The only destination is `https://eutils.ncbi.nlm.nih.gov`, with the
  fixed base path `/entrez/eutils/` and three fixed endpoint scripts
  (`esearch.fcgi`, `esummary.fcgi`, `efetch.fcgi`) over the `pubmed` and `pmc`
  databases. Redirects are not followed, so a response cannot move a request to
  another host. Caller values only ever become percent-encoded query values.
- **What is sent.** The search term (capped at 400 characters), or a PMID /
  PMCID, plus fixed identity parameters: `tool=mingming`, a project contact
  email (`gulrungkhan@mingming.app`), and the User-Agent
  `MingMing/<version> (+https://github.com/Grung-khan/MingMing)`.
- **No API key in v1.** No NCBI key, account, login or user identity is used.
  NCBI sees the request content, the fixed identity parameters and the
  connecting IP address.
- **Never sent.** Libraries or library excerpts, database files or paths,
  notes, chat history, the Gemini API key, or any other local user data.
- **No patient identifiers.** The only free text is the search term, and the
  app does not detect identifiers in it. The setting warns not to search for
  patient identifiers - do not enter patient data.
- **Rate limits and cache.** Requests are spaced 350 ms apart locally (the
  documented no-key ceiling is 3 per second). Answers are cached in RAM only
  (32 entries, 10 minute TTL); a cache hit sends no request. There is no disk
  cache. Bodies are capped at 2 MiB while streaming, with a 5 s connect and
  15 s request timeout. The tool session adds per-conversation budgets: 12
  network calls, 10 tool calls and 40 000 retrieved characters (20 000 per
  article or abstract).
- **Errors.** Failures are returned as fixed codes (`ncbi_offline`,
  `ncbi_timeout`, `ncbi_http_400`, `ncbi_http_429`, `ncbi_http_5xx`,
  `ncbi_invalid_id`, `ncbi_disabled`), never as a URL or an upstream body.
- **Kill switch.** `MINGMING_NCBI_DISABLED=1` makes the command return
  `ncbi_disabled` without touching the network.

Out of scope: vulnerabilities in third-party content databases or in the
publishers' files that users import.
