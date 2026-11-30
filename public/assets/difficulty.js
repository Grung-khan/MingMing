// ----------------------------------------------------------------
// difficulty.js — Difficulty level mapping utilities
// ----------------------------------------------------------------
// Maps between difficulty names (Easy, Moderate, Hard) and numeric
// scores (1, 3, 5). Provides getDifficultyScore (name→number) and
// scoreToDifficulty (number→name) for session analytics.
//
// Exports: scoreToDifficulty, getDifficultyScore
// Imports: none
// Used by: session-services.js, analytics, scoring
// ----------------------------------------------------------------

const difficultyToScore = {
    Easy: 1,
    Moderate: 3,
    Hard: 5
}, scoreToDifficulty = {
    1: "Easy",
    3: "Moderate",
    5: "Hard"
};

function getDifficultyScore(name) {
    return difficultyToScore[name] ?? 3;
}

export { scoreToDifficulty, getDifficultyScore };
