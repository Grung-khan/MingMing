// ----------------------------------------------------------------
// screen-modes.js — the one numeric screen enum
// ----------------------------------------------------------------
// Used by the shell router, the sidebar, the top bar and the deep-link
// resolver. Values are stable: they are persisted in session state.
//
// Exports: NAV_MODES
// Imports: none (leaf module)
// ----------------------------------------------------------------

const NAV_MODES = Object.freeze({
    Home: 0,
    ArticleReview: 3,
    SessionSetup: 5,
    Profile: 6,
    Qbanks: 13,
    Flashcards: 14,
    Notebook: 16,
    ResourceManagement: 17,
    CCS: 18
});

export { NAV_MODES };
