# Database schema docs

Published schemas for user-supplied MingMing resources. Each document states
the canonical manifest `adapter` value for its family; where a legacy adapter
value is still accepted on read, the document says so next to that value.

- [Question Bank Schema](schema-qbank.md) — `type: qbank`; adapters `qbank` (legacy `uworld`), `exam-qbank` (legacy `nbme`), `study-qbank` (legacy `amboss`): `Questions`, `Answers`, `Subjects`, `Systems`, optional `Refs`/`Search`, linked question sets.
- [Article Library Schema](schema-article.md) — `article` (`type: library`): `Docs` + `TOC` article libraries.
- [Supplemental Article Library Schema](schema-supplemental-article.md) — `article-parts` (`type: library`): the supplemental article variant of the article family.
- [Drug Reference Schema](schema-drug-reference.md) — `drug-reference` (`type: library`): monograph documents, chapters, fields and views.
- [Clinical Workflow Schema](schema-clinical-workflow.md) — `clinical-workflow` (`type: library`): a folder of databases, JSON configs and image assets driving the workflow screens.
- [Flashcard Schema](schema-flashcard.md) — flashcard decks, laid out like a question bank.
- [CCS Case Bank Schema](schema-ccs.md) — `ccs` (`type: ccs`) case banks.
- [Manifest template](manifest-template.json) — a minimal `manifest.json` with the routing fields (`type`, `adapter`, `primaryDb`).

See the [README Disclaimer](../README.md#disclaimer): this repository distributes no databases or content.
Resources are user-supplied, and responsibility for them rests solely with the user.
