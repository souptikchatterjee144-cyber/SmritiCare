/**
 * SmritiCare - Firebase Integration for game.html
 * =================================================
 * Add this script to game.html before the closing </body> tag.
 * Replace YOUR_FIREBASE_CONFIG with values from Firebase Console:
 *   Project Settings → General → Your apps → SDK setup and configuration
 *
 * Usage:
 *   SmritiCare.saveSession("patient_001", { ... })
 *   SmritiCare.getProgress("patient_001")
 */

// ─── 1. Firebase SDK (via CDN) ───────────────────────────────────────────────
// Add these <script> tags in your <head> BEFORE this script:
//
// <script type="module">
//   import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.0/firebase-app.js";
//   import { getDatabase, ref, onValue } from "https://www.gstatic.com/firebasejs/10.12.0/firebase-database.js";
// </script>

// ─── 2. Firebase Config ──────────────────────────────────────────────────────
// Replace with your actual Firebase project config from Firebase Console
const FIREBASE_CONFIG = {
  apiKey: "YOUR_API_KEY",
  authDomain: "YOUR_PROJECT_ID.firebaseapp.com",
  databaseURL: "https://YOUR_PROJECT_ID-default-rtdb.firebaseio.com",
  projectId: "YOUR_PROJECT_ID",
  storageBucket: "YOUR_PROJECT_ID.appspot.com",
  messagingSenderId: "YOUR_SENDER_ID",
  appId: "YOUR_APP_ID",
};

// ─── 3. Cloud Functions Base URL ─────────────────────────────────────────────
// After deploying: firebase deploy --only functions
// Replace with your actual Functions URL from Firebase Console → Functions
const FUNCTIONS_BASE_URL = "https://us-central1-YOUR_PROJECT_ID.cloudfunctions.net";

// ─── 4. SmritiCare Game API Helper ───────────────────────────────────────────
const SmritiCare = (() => {
  /**
   * Save a completed game session.
   * Automatically triggers the adaptive engine on the backend.
   *
   * @param {string} patientId - Unique patient identifier
   * @param {Object} sessionData - Session details
   * @param {string} sessionData.date - "YYYY-MM-DD" (optional, defaults to today)
   * @param {number} sessionData.gamesPlayed - Number of games in this session
   * @param {number} sessionData.timeSpent - Time in seconds
   * @param {number} sessionData.engagement - 0.0 to 1.0
   * @param {string} sessionData.lastGame - Name of the last game played
   * @param {number} sessionData.reminiscenceScore - Score 0–10
   * @param {number} sessionData.patternScore - Score 0–10
   * @returns {Promise<{ success: boolean, adaptive: Object }>}
   *
   * @example
   * const result = await SmritiCare.saveSession("patient_001", {
   *   gamesPlayed: 2,
   *   timeSpent: 900,
   *   engagement: 0.8,
   *   lastGame: "reminiscence",
   *   reminiscenceScore: 7.5,
   *   patternScore: 6.8
   * });
   * console.log(result.adaptive.difficulty); // "hard", "medium", or "easy"
   */
  async function saveSession(patientId, sessionData) {
    const payload = {
      patientId,
      date: sessionData.date || new Date().toISOString().split("T")[0],
      gamesPlayed: sessionData.gamesPlayed || 1,
      timeSpent: sessionData.timeSpent || 0,
      engagement: sessionData.engagement || 0,
      lastGame: sessionData.lastGame || "unknown",
      reminiscenceScore: sessionData.reminiscenceScore,
      patternScore: sessionData.patternScore,
    };

    const response = await fetch(`${FUNCTIONS_BASE_URL}/api/api/save-session`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });

    if (!response.ok) {
      const err = await response.json();
      throw new Error(`Save session failed: ${err.error}`);
    }

    return response.json();
  }

  /**
   * Get the current adaptive difficulty level for a patient.
   *
   * @param {string} patientId - Unique patient identifier
   * @returns {Promise<{ patientId: string, progress: Object }>}
   *
   * @example
   * const data = await SmritiCare.getProgress("patient_001");
   * // Apply adaptive difficulty to game
   * if (data.progress.difficulty === "hard") {
   *   loadHardLevel();
   * } else if (data.progress.difficulty === "medium") {
   *   loadMediumLevel();
   * } else {
   *   loadEasyLevel();
   * }
   */
  async function getProgress(patientId) {
    const response = await fetch(
      `${FUNCTIONS_BASE_URL}/api/api/get-progress?patientId=${encodeURIComponent(patientId)}`
    );

    if (!response.ok) {
      const err = await response.json();
      throw new Error(`Get progress failed: ${err.error}`);
    }

    return response.json();
  }

  return { saveSession, getProgress };
})();

// ─── 5. Example: Load correct difficulty on game start ───────────────────────
// Call this when game.html loads to get the right difficulty level
async function initGameDifficulty(patientId) {
  try {
    const data = await SmritiCare.getProgress(patientId);
    const { difficulty, adaptiveLevel } = data.progress;

    console.log(`SmritiCare: Patient difficulty → ${difficulty} (Level ${adaptiveLevel})`);

    // Set game difficulty in your game logic:
    // window.gameDifficulty = difficulty;
    // window.adaptiveLevel = adaptiveLevel;
    // startGame(difficulty);

    return { difficulty, adaptiveLevel };
  } catch (error) {
    // Fallback to medium if no progress data yet
    console.warn("SmritiCare: No progress data found. Defaulting to medium.", error.message);
    return { difficulty: "medium", adaptiveLevel: 2 };
  }
}

// ─── 6. Example: Save session after game ends ────────────────────────────────
async function onGameEnd(patientId, gameResult) {
  try {
    const result = await SmritiCare.saveSession(patientId, {
      gamesPlayed: gameResult.gamesPlayed,
      timeSpent: gameResult.timeSpent,
      engagement: gameResult.engagement,
      lastGame: gameResult.lastGame,
      reminiscenceScore: gameResult.reminiscenceScore,
      patternScore: gameResult.patternScore,
    });

    console.log("SmritiCare: Session saved. New difficulty:", result.adaptive.difficulty);
    // Update UI with new difficulty:
    // showDifficultyBadge(result.adaptive.difficulty);

    return result;
  } catch (error) {
    console.error("SmritiCare: Failed to save session:", error.message);
  }
}

// ─── Export for module usage (optional) ──────────────────────────────────────
if (typeof module !== "undefined") {
  module.exports = { SmritiCare, initGameDifficulty, onGameEnd };
}
