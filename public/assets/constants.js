// ----------------------------------------------------------------
// constants.js — Application constants and localStorage keys
// ----------------------------------------------------------------
// Defines LS_KEYS (localStorage key names for tokens, user data,
// settings).
//
// Exports: LS_KEYS, Z_LAYER
// Used by: platform.js, unified-resource-manager.js, many services
// ----------------------------------------------------------------


const LS_KEYS = {
    USERNAME: "MM_username",
    USER_ID: "MM_user_id",
    // Pre-v0.14 id key (lowercase). It is a DIFFERENT stored string from
    // USER_ID and must never be collapsed into it: old installs still have
    // their id here and the migration reads it.
    USER_ID_LEGACY: "mm_user_id",
    USER_DATA: "MM_user_data",
    USER_PROGRESS: "MM_user_progress",
    // Rust (backup.rs) reads this key by its literal value; Rust cannot
    // import a JS constant, so the stored string must never change.
    USER_PROGRESS_DATA: "MM_user_progress_data",
    GAME_STATE: "MM_game_state",
    INTERRUPTED_SESSIONS: "MM_interrupted_sessions",
    // Legacy flashcard aliases: older builds wrote these MM_* keys. They are
    // still read for migration, but the stored strings must never change.
    FLASHCARD_DECKS: "MM_flashcard_decks",
    FLASHCARDS: "MM_flashcards",
    // Live flashcard storage keys (the strings the app actually writes).
    FLASHCARD_DECKS_LIVE: "flashcardDecks",
    FLASHCARDS_LIVE: "flashcards",
    FLASHCARD_DRAFT_LIVE: "flashcard_draft",
    SELECTED_DECK_ID: "selectedDeckId",
    FLASHCARD_STUDY_CONFIG: "flashcard_study_config",
    FLASHCARD_BROWSE_CONFIG: "flashcard_browse_config",
    FLASHCARD_PROGRESS: "flashcard_progress",
    FLASHCARD_PROGRESS_CARD: "flashcard_progress_card",
    FLASHCARD_LAST_TAG: "MM_flashcard_last_tag",
    DB_CARD_MARKS: "MM_db_card_marks",
    THEME: "MM_theme",
    SOUND_SETTINGS: "MM_sound_settings",
    APP_VERSION: "MM_app_version",
    UPDATE_AUTO_CHECK: "mm_update_auto_check",
    UPDATE_LAST_PROMPT_DATE: "mm_update_last_prompt_date",
    PWA_UPDATE_DISMISSED: "mm_pwa_update_dismissed",
    CONTENT_FONT: "mm_content_font",
    HIGHLIGHT_COLOR_INDEX: "MM_highlight_color_index",
    AI_SETTINGS: "MM_ai_settings",
    AI_WALKTHROUGHS: "MM_ai_walkthroughs",
    AI_CHAT_HISTORY: "MM_ai_chat_history",
    AI_PROMPTS: "MM_ai_prompts",
    // Standalone flag ("1" or absent, default off) for auto-saving every
    // generated wrong-answer digest as a note.
    autoSaveDigest: "mm_ai_autosave_digest",
    FIRST_LAUNCH: "MM_first_launch",
    MIGRATION_COMPLETE: "MM_migration_complete",
    FILTER_PRESETS: "MM_qbank_filter_presets",
    QBANK_LIBRARY_MAP: "MM_qbank_library_map",
    QBANK_APPEARANCE_MAP: "MM_qbank_appearance_map",
    QBANK_AI_MAP: "MM_qbank_ai_map",
    QBANK_SESSION_MAX_QUESTIONS: "MM_qbank_session_max_questions",
    QBANK_QUIZ_SETTINGS: "MM_qbank_quiz_settings",
    SESSION_SEQUENCE: "MM_session_sequence",
    PAGE_THEME: "MM_page_theme",
    READER_SETTINGS: "MM_reader_settings",
    LAST_OPENED_ARTICLE: "MM_last_opened_article",
    BACKUP_REMINDER_ENABLED: "MM_backup_reminder_enabled",
    BACKUP_REMINDER_LAST_SHOWN: "MM_backup_reminder_last_shown",
    ARTICLE_BOOKMARKS: "mm_article_bookmarks",
    USER_PROGRESS_LOCAL: "MM_user_progress_local",
    RESET_EPOCH: "MM_reset_epoch",
    RESOURCE_CATALOG_CACHE: "MM_resource_catalog_cache",
    cache: (e, t) => `MM_cache_${e}_${t}`,
    partialDownload: e => `MM_partial_download_${e}`,
    resourceManifest: e => `resource_manifest_${e}`,
    tempKey: e => `MM_temp_key_${e}`,
    NOTES_MIGRATED: "mm_notes_migrated",
    NOTE_DRAFT: e => `mm_note_draft_${e}`,
    ABOUT_SEEN_VERSION: "mm_about_seen_version",
    QUICK_RESUME_ARTICLE: "mm_quick_resume_article",
    QUICK_RESUME_DISMISSED: "mm_quick_resume_dismissed",
    ABOUT_DOC: e => `mm_about_doc_${e}`,
    // CCS case simulator progress (scoped rows like qbank progress). The
    // stored strings must stay stable: backup/reset match these prefixes.
    CCS_PROGRESS: "ccs_progress",
    CCS_ACTIVE: "ccs_active",
    CCS_EXAM: "ccs_exam"
};

// Stacking layers used by the shell and overlays. Every value is the
// number that was already hard-coded at the call site; naming them must
// never change the order (header < dialog < sidebar < import modal <
// sheet < flashcard menu). CSS-owned layers sit above: the update prompt
// at 1000000 and the boot loader at 2147483647.
const Z_LAYER = Object.freeze({
    header: 30,
    dialog: 50,
    sidebar: 100,
    mediaChrome: 10,
    mediaControls: 20,
    imageViewer: 10001,
    importBackdrop: 9998,
    importModal: 9999,
    sheetBackdrop: 99998,
    sheet: 99999,
    flashcardMenu: 999999
});

export { LS_KEYS, Z_LAYER };
