# MingMing

Your all-in-one study companion for medical exam preparation.

## About the App

MingMing helps you study with question banks, medical libraries, and flashcards in one place. It is designed for focused, daily practice with a clean workflow: choose a resource, open it, and study.

## Core Features

- **Qbanks** - Practice questions with organized categories and quick access to your installed resources.
- **Library** - Read article-based medical references from supported local resources.
- **Flashcards** - Review decks for active recall and long-term retention.
- **Local-First Access** - Study from your downloaded/imported resources directly in the app.
- **Integrated with AI features** - MingMing has built-in AI integration. A free API key can be obtained form google which is required to avail this feature. 
- **Offline-Nature** - The app is designed to work fully offline. The only network calls are the in-built AI features (when you use them) and the startup GitHub Releases check for app updates (choosing **Ask later** skips further checks for the rest of that day).

## Importing ZIP Files

You can add new qbanks, libraries or flashcards resources by importing a ZIP file.

### How to Import

1. Open the import option inside the app.
2. Select your ZIP file.
3. Wait for import to finish.
4. Go to the tab and open your newly imported resource.

### ZIP Folder Format (Important)

Your ZIP should contain one main folder at the top, and the qbank files inside that folder.

Good example:

```text
MyQbank.zip
  MyQbank/
    questions.db
    media/
```

Avoid zips with loose files at the top level, or multiple unrelated top-level folders.


# Note
If a resource does not open, re-check the ZIP structure and try importing again.

## Disclaimer

MingMing is an independent study tool. It is **not affiliated with, endorsed
by, or sponsored by** any publisher, exam board, or educational institution
(including, but not limited to, NBME, AMBOSS, UWorld, UpToDate, Lexicomp,
AccessMedicine, or VisualDx). Product and company names are used only to
describe compatibility with user-supplied resources.

MingMing ships no content of its own. All question banks, libraries, and
flashcard decks are supplied by the user, who is responsible for ensuring
they have the right to use them.

## Acknowledgements

- [Lucide](https://lucide.dev) icons via
  [`lucide-react`](https://github.com/lucide-icons/lucide) (ISC License;
  portions derived from Feather, MIT) — see
  [`THIRD_PARTY_NOTICES.md`](THIRD_PARTY_NOTICES.md) for full icon and asset
  credits.
