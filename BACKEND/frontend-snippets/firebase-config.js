/**
 * SmritiCare — Client-Side Firebase Integration for game.html
 * ============================================================
 * No Cloud Functions required. All logic runs in the browser using
 * the Firebase Realtime Database JS SDK directly.
 * Requires Firebase Authentication (Anonymous) for secure DB access.
 *
 * HOW TO USE IN game.html:
 *   Add this as a <script type="module"> before </body>:
 *
 *   <script type="module" src="./firebase-config.js"></script>
 *
 *   OR inline the contents inside a <script type="module"> block.
 */

import { initializeApp, getApps } from "https://www.gstatic.com/firebasejs/10.12.0/firebase-app.js";
import { getAuth, signInAnonymously, onAuthStateChanged } from "https://www.gstatic.com/firebasejs/10.12.0/firebase-auth.js";
import {
  getDatabase,
  ref,
  set,
  get,
  update,
} from "https://www.gstatic.com/firebasejs/10.12.0/firebase-database.js";

// ─── Firebase Config ─────────────────────────────────────────────────────────
const FIREBASE_CONFIG = {
  apiKey:            "AIzaSyCAbalHfRKqnR8e2j0C2DJm1nnKDCzAnEA",
  authDomain:        "smriticare-sc144.firebaseapp.com",
  databaseURL:       "https://smriticare-sc144-default-rtdb.firebaseio.com",
  projectId:         "smriticare-sc144",
  storageBucket:     "smriticare-sc144.firebasestorage.app",
  messagingSenderId: "12556370091",
  appId:             "1:12556370091:web:bcf44503679f10afcff7ee",
  measurementId:     "G-QF9W4N3YS5",
};

// ─── Initialize Firebase (safe against double-init) ──────────────────────────
const firebaseApp = getApps().length === 0
  ? initializeApp(FIREBASE_CONFIG)
  : getApps()[0];
const db = getDatabase(firebaseApp);
const auth = getAuth(firebaseApp);

// ─── Firebase Anonymous Authentication ───────────────────────────────────────
let authPromise = null;

/**
 * Ensures an authenticated user session (anonymous sign-in).
 * Resolves with the Firebase User object before any DB operation occurs.
 */
function ensureAuth() {
  if (auth.currentUser) {
    return Promise.resolve(auth.currentUser);
  }
  if (authPromise) return authPromise;

  authPromise = new Promise((resolve, reject) => {
    const unsubscribe = onAuthStateChanged(
      auth,
      async (user) => {
        if (user) {
          unsubscribe();
          resolve(user);
        } else {
          try {
            const userCredential = await signInAnonymously(auth);
            unsubscribe();
            resolve(userCredential.user);
          } catch (err) {
            unsubscribe();
            authPromise = null; // Allow retry on error
            reject(err);
          }
        }
      },
      (error) => {
        unsubscribe();
        authPromise = null;
        reject(error);
      }
    );
  });

  return authPromise;
}

// Automatically initiate anonymous authentication on page load
ensureAuth()
  .then((user) => {
    console.log("SmritiCare: Anonymous auth active (UID:", user.uid, ")");
  })
  .catch((err) => {
    console.warn("SmritiCare: Anonymous auth pending/failed:", err.message);
  });

// ═════════════════════════════════════════════════════════════════════════════
// ADAPTIVE ENGINE  (mirrors the server-side logic exactly)
// ═════════════════════════════════════════════════════════════════════════════

/**
 * Computes adaptive difficulty from game scores.
 *   avgScore > 7   → difficulty: "hard",   adaptiveLevel: 3
 *   avgScore 5–7   → difficulty: "medium", adaptiveLevel: 2
 *   avgScore < 5   → difficulty: "easy",   adaptiveLevel: 1
 *
 * @param {number} reminiscenceScore  0–10
 * @param {number} patternScore       0–10
 * @returns {{ difficulty: string, adaptiveLevel: number, avgScore: number }}
 */
function computeAdaptiveDifficulty(reminiscenceScore, patternScore) {
  const avg = (reminiscenceScore + patternScore) / 2;
  if (avg > 7)  return { difficulty: "hard",   adaptiveLevel: 3, avgScore: parseFloat(avg.toFixed(2)) };
  if (avg >= 5) return { difficulty: "medium", adaptiveLevel: 2, avgScore: parseFloat(avg.toFixed(2)) };
  return           { difficulty: "easy",   adaptiveLevel: 1, avgScore: parseFloat(avg.toFixed(2)) };
}

/**
 * Computes engagement level from total session count and latest score.
 * @returns {string} "high" | "moderate" | "low"
 */
function computeEngagementLevel(sessionCount, avgScore) {
  if (sessionCount >= 3 && avgScore >= 6.5) return "high";
  if (sessionCount >= 1 && avgScore >= 4)   return "moderate";
  return "low";
}

/**
 * Converts a raw numeric score to a trend word for safe external display.
 * @returns {string} "high" | "medium" | "low" | "none"
 */
function scoreToTrendWord(score) {
  if (score === 0) return "none";
  if (score > 7)   return "high";
  if (score >= 5)  return "medium";
  return "low";
}

// ═════════════════════════════════════════════════════════════════════════════
// API: saveSession
// ═════════════════════════════════════════════════════════════════════════════

/**
 * Saves a completed game session to Firebase and updates adaptive progress.
 * Writes to: sessions/{patientId}, progress/{patientId}, engagement/{patientId}
 *
 * @param {string} patientId
 * @param {Object} sessionData
 * @param {string} [sessionData.date]               "YYYY-MM-DD", defaults to today
 * @param {number} [sessionData.gamesPlayed]         default 1
 * @param {number} [sessionData.timeSpent]           seconds, default 0
 * @param {number} [sessionData.engagement]          0.0–1.0, default 0
 * @param {string} [sessionData.lastGame]            game name
 * @param {number}  sessionData.reminiscenceScore   0–10  ← required
 * @param {number}  sessionData.patternScore        0–10  ← required
 *
 * @returns {Promise<{ difficulty: string, adaptiveLevel: number }>}
 */
async function saveSession(patientId, sessionData) {
  if (sessionData.reminiscenceScore === undefined || sessionData.patternScore === undefined) {
    throw new Error("reminiscenceScore and patternScore are required");
  }

  // Ensure authentication before database write
  const user = await ensureAuth();
  const effectivePatientId = patientId || user.uid;

  // On first session creation for a custom patientId, register creator as initial owner
  if (effectivePatientId !== user.uid) {
    try {
      await set(ref(db, `patientOwners/${effectivePatientId}/${user.uid}`), true);
    } catch {
      // If already created, subsequent writes are rejected by !data.exists() rule; ignore and proceed.
    }
  }

  const sessionDate = sessionData.date || new Date().toISOString().split("T")[0];
  const timestamp   = new Date().toISOString();
  const gamesPlayed = sessionData.gamesPlayed || 1;
  const timeSpent   = sessionData.timeSpent   || 0;

  // 1. Run adaptive engine
  const adaptive = computeAdaptiveDifficulty(
    sessionData.reminiscenceScore,
    sessionData.patternScore
  );

  // 2. Write session record
  await set(ref(db, `sessions/${effectivePatientId}`), {
    date:        sessionDate,
    gamesPlayed: gamesPlayed,
    timeSpent:   timeSpent,
    engagement:  sessionData.engagement || 0,
    lastGame:    sessionData.lastGame   || "unknown",
    timestamp,
  });

  // 3. Write progress — store scores internally so engine can use them
  //    but they are never exposed through getProgress()
  await set(ref(db, `progress/${effectivePatientId}`), {
    _reminiscenceScore: sessionData.reminiscenceScore,  // underscore = internal only
    _patternScore:      sessionData.patternScore,
    _avgScore:          adaptive.avgScore,
    difficulty:         adaptive.difficulty,
    adaptiveLevel:      adaptive.adaptiveLevel,
    lastUpdated:        timestamp,
  });

  // 4. Read existing engagement to merge, then write back
  const engSnap = await get(ref(db, `engagement/${effectivePatientId}`));
  const existing = engSnap.val() || {
    _dailyScores: {},
    dailyActivity: {},
    weeklyTrend:   [],
    engagementLevel: "low",
  };

  // Accumulate today's activity
  const today     = existing.dailyActivity[sessionDate] || { sessions: 0, timeSpent: 0 };
  const todayScore= adaptive.avgScore;
  existing._dailyScores[sessionDate]   = todayScore;
  existing.dailyActivity[sessionDate]  = {
    sessions:  today.sessions  + gamesPlayed,
    timeSpent: today.timeSpent + timeSpent,
  };

  // Rebuild 7-day weeklyTrend as words
  const todayObj = new Date(sessionDate);
  const weeklyTrend = Array.from({ length: 7 }, (_, i) => {
    const d   = new Date(todayObj);
    d.setDate(todayObj.getDate() - (6 - i));
    const key = d.toISOString().split("T")[0];
    return scoreToTrendWord(existing._dailyScores[key] || 0);
  });

  // Recompute engagement level
  const totalSessions = Object.values(existing.dailyActivity)
    .reduce((sum, day) => sum + day.sessions, 0);
  const engagementLevel = computeEngagementLevel(totalSessions, adaptive.avgScore);

  await set(ref(db, `engagement/${effectivePatientId}`), {
    _dailyScores:    existing._dailyScores,   // internal — prefixed, not for UI
    dailyActivity:   existing.dailyActivity,
    weeklyTrend,
    engagementLevel,
  });

  return { difficulty: adaptive.difficulty, adaptiveLevel: adaptive.adaptiveLevel };
}

// ═════════════════════════════════════════════════════════════════════════════
// API: getProgress  (score-sanitized — mirrors server response shape)
// ═════════════════════════════════════════════════════════════════════════════

/**
 * Fetches patient's adaptive difficulty — raw scores are never returned.
 *
 * @param {string} [patientId] — defaults to current authenticated UID
 * @returns {Promise<{ patientId: string, progress: { difficulty, adaptiveLevel, lastUpdated } }>}
 */
async function getProgress(patientId) {
  // Ensure authentication before database read
  const user = await ensureAuth();
  const effectivePatientId = patientId || user.uid;


  const snap = await get(ref(db, `progress/${effectivePatientId}`));
  const raw  = snap.val();

  if (!raw) {
    throw new Error(`No progress data found for patient: ${effectivePatientId}`);
  }

  // Strip all underscore-prefixed internal fields — only return derived labels
  return {
    patientId: effectivePatientId,
    progress: {
      difficulty:    raw.difficulty,
      adaptiveLevel: raw.adaptiveLevel,
      lastUpdated:   raw.lastUpdated,
    },
  };
}

// ═════════════════════════════════════════════════════════════════════════════
// GAME HELPERS  — call these from game.html
// ═════════════════════════════════════════════════════════════════════════════

/**
 * Call on game load to fetch the correct difficulty level.
 * Falls back to "medium" if no prior session data exists.
 *
 * @param {string} patientId
 * @returns {Promise<{ difficulty: string, adaptiveLevel: number }>}
 */
async function initGameDifficulty(patientId) {
  try {
    const data = await getProgress(patientId);
    const { difficulty, adaptiveLevel } = data.progress;
    console.log(`SmritiCare: Difficulty → ${difficulty} (Level ${adaptiveLevel})`);
    return { difficulty, adaptiveLevel };
  } catch {
    console.warn("SmritiCare: No prior data — defaulting to medium.");
    return { difficulty: "medium", adaptiveLevel: 2 };
  }
}

/**
 * Call when a game session ends to persist results and get updated difficulty.
 *
 * @param {string} patientId
 * @param {Object} gameResult  — same shape as saveSession sessionData
 * @returns {Promise<{ difficulty: string, adaptiveLevel: number }>}
 */
async function onGameEnd(patientId, gameResult) {
  try {
    const result = await saveSession(patientId, gameResult);
    console.log("SmritiCare: Session saved. New difficulty:", result.difficulty);
    return result;
  } catch (err) {
    console.error("SmritiCare: Failed to save session:", err.message);
  }
}

// ─── Exports ─────────────────────────────────────────────────────────────────
export {
  auth,
  ensureAuth,
  saveSession,
  getProgress,
  initGameDifficulty,
  onGameEnd,
};

// ─── Auto-expose on window for non-module game scripts ───────────────────────
window.SmritiCareGame = {
  auth,
  ensureAuth,
  saveSession,
  getProgress,
  initGameDifficulty,
  onGameEnd,
};
