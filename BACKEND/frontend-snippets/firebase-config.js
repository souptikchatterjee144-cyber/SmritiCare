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
// ═════════════════════════════════════════════════════════════════════════════
// OFFLINE QUEUE & CACHE MANAGER
// ═════════════════════════════════════════════════════════════════════════════

const OFFLINE_QUEUE_KEY = "smriticare_offline_queue";
const CACHED_PROGRESS_PREFIX = "smriticare_cached_progress_";

function getOfflineQueue() {
  try {
    const raw = localStorage.getItem(OFFLINE_QUEUE_KEY);
    return raw ? JSON.parse(raw) : [];
  } catch {
    return [];
  }
}

function enqueueOfflineSession(item) {
  try {
    const queue = getOfflineQueue();
    queue.push(item);
    localStorage.setItem(OFFLINE_QUEUE_KEY, JSON.stringify(queue));
    console.log(`SmritiCare: [Offline] Session stored in local queue (${queue.length} pending).`);
  } catch (err) {
    console.warn("SmritiCare: Could not write to offline queue:", err.message);
  }
}

function dequeueOfflineSession(targetItem) {
  try {
    let queue = getOfflineQueue();
    queue = queue.filter(
      (item) => item.queuedAt !== targetItem.queuedAt || item.patientId !== targetItem.patientId
    );
    localStorage.setItem(OFFLINE_QUEUE_KEY, JSON.stringify(queue));
  } catch (err) {
    console.warn("SmritiCare: Could not update offline queue:", err.message);
  }
}

function clearOfflineQueue() {
  try {
    localStorage.removeItem(OFFLINE_QUEUE_KEY);
  } catch {}
}

function saveLocalCachedProgress(patientId, adaptive) {
  try {
    localStorage.setItem(
      `${CACHED_PROGRESS_PREFIX}${patientId}`,
      JSON.stringify({
        difficulty: adaptive.difficulty,
        adaptiveLevel: adaptive.adaptiveLevel,
        lastUpdated: new Date().toISOString(),
      })
    );
  } catch {}
}

function getLocalCachedProgress(patientId) {
  try {
    const raw = localStorage.getItem(`${CACHED_PROGRESS_PREFIX}${patientId}`);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

function dispatchSyncEvent(status, count = 0) {
  try {
    window.dispatchEvent(
      new CustomEvent("smriticare:sync", {
        detail: { status, count, timestamp: new Date().toISOString() },
      })
    );
  } catch {}
}

let syncPromise = null;
function autoSyncOfflineSessions() {
  if (!navigator.onLine) return Promise.resolve(0);
  if (syncPromise) return syncPromise;

  const queue = getOfflineQueue();
  if (queue.length === 0) return Promise.resolve(0);

  console.log(`SmritiCare: Connection restored. Auto-syncing ${queue.length} offline session(s) to Firebase...`);
  dispatchSyncEvent("syncing", queue.length);

  syncPromise = (async () => {
    try {
      const user = await ensureAuth();
      let syncedCount = 0;

      for (const item of [...queue]) {
        const { patientId, sessionData, adaptive } = item;
        const effectivePatientId = patientId || user.uid;

        if (effectivePatientId !== user.uid) {
          try {
            await set(ref(db, `patientOwners/${effectivePatientId}/${user.uid}`), true);
          } catch {}
        }

        const sessionDate = sessionData.date || new Date().toISOString().split("T")[0];
        const timestamp   = item.queuedAt || new Date().toISOString();
        const gamesPlayed = sessionData.gamesPlayed || 1;
        const timeSpent   = sessionData.timeSpent   || 0;

        // 1. Write session
        await set(ref(db, `sessions/${effectivePatientId}`), {
          date:        sessionDate,
          gamesPlayed: gamesPlayed,
          timeSpent:   timeSpent,
          engagement:  sessionData.engagement || 0,
          lastGame:    sessionData.lastGame   || "unknown",
          timestamp,
        });

        // 2. Write progress
        await set(ref(db, `progress/${effectivePatientId}`), {
          _reminiscenceScore: sessionData.reminiscenceScore,
          _patternScore:      sessionData.patternScore,
          _avgScore:          adaptive.avgScore,
          difficulty:         adaptive.difficulty,
          adaptiveLevel:      adaptive.adaptiveLevel,
          lastUpdated:        timestamp,
        });

        // 3. Update engagement
        const engSnap = await get(ref(db, `engagement/${effectivePatientId}`));
        const existing = engSnap.val() || {
          _dailyScores: {},
          dailyActivity: {},
          weeklyTrend:   [],
          engagementLevel: "low",
        };

        const today = existing.dailyActivity[sessionDate] || { sessions: 0, timeSpent: 0 };
        existing._dailyScores[sessionDate]  = adaptive.avgScore;
        existing.dailyActivity[sessionDate] = {
          sessions:  today.sessions  + gamesPlayed,
          timeSpent: today.timeSpent + timeSpent,
        };

        const todayObj = new Date(sessionDate);
        const weeklyTrend = Array.from({ length: 7 }, (_, i) => {
          const d = new Date(todayObj);
          d.setDate(todayObj.getDate() - (6 - i));
          const key = d.toISOString().split("T")[0];
          return scoreToTrendWord(existing._dailyScores[key] || 0);
        });

        const totalSessions = Object.values(existing.dailyActivity)
          .reduce((sum, day) => sum + day.sessions, 0);
        const engagementLevel = computeEngagementLevel(totalSessions, adaptive.avgScore);

        await set(ref(db, `engagement/${effectivePatientId}`), {
          _dailyScores:    existing._dailyScores,
          dailyActivity:   existing.dailyActivity,
          weeklyTrend,
          engagementLevel,
        });

        dequeueOfflineSession(item);
        syncedCount++;
      }

      console.log(`SmritiCare: ✅ Auto-synced ${syncedCount} session(s) to Firebase!`);
      dispatchSyncEvent("synced", syncedCount);
      return syncedCount;
    } catch (err) {
      console.warn("SmritiCare: Auto-sync interrupted, will retry on reconnection:", err.message);
      dispatchSyncEvent("error", queue.length);
      throw err;
    } finally {
      syncPromise = null;
    }
  })();

  return syncPromise;
}

// Attach automatic sync listeners
window.addEventListener("online", () => {
  console.log("SmritiCare: Device came online. Triggering auto-sync...");
  dispatchSyncEvent("online");
  autoSyncOfflineSessions();
});

window.addEventListener("offline", () => {
  console.log("SmritiCare: Device went offline.");
  dispatchSyncEvent("offline", getOfflineQueue().length);
});

// Auto-sync on page load if online
if (navigator.onLine) {
  setTimeout(() => autoSyncOfflineSessions(), 1500);
}

// ═════════════════════════════════════════════════════════════════════════════
// API: saveSession (with automatic offline queuing & fallback)
// ═════════════════════════════════════════════════════════════════════════════

/**
 * Saves a completed game session to Firebase and updates adaptive progress.
 * If offline or if network write fails, gracefully queues data in localStorage
 * and returns the computed adaptive difficulty so gameplay is never blocked.
 *
 * @param {string} patientId
 * @param {Object} sessionData
 * @returns {Promise<{ difficulty: string, adaptiveLevel: number, offline?: boolean }>}
 */
async function saveSession(patientId, sessionData) {
  if (sessionData.reminiscenceScore === undefined || sessionData.patternScore === undefined) {
    throw new Error("reminiscenceScore and patternScore are required");
  }

  // 1. Run adaptive engine immediately in memory
  const adaptive = computeAdaptiveDifficulty(
    sessionData.reminiscenceScore,
    sessionData.patternScore
  );

  const isOffline = !navigator.onLine;
  const effectivePatientId = patientId || (auth.currentUser ? auth.currentUser.uid : "offline_patient");

  // If offline, queue locally and return immediately
  if (isOffline) {
    console.log("SmritiCare: [Offline] Device is offline. Storing session locally...");
    enqueueOfflineSession({
      patientId: effectivePatientId,
      sessionData,
      adaptive,
      queuedAt: new Date().toISOString(),
    });
    saveLocalCachedProgress(effectivePatientId, adaptive);
    dispatchSyncEvent("offline-queued", getOfflineQueue().length);
    return { difficulty: adaptive.difficulty, adaptiveLevel: adaptive.adaptiveLevel, offline: true };
  }

  try {
    // Ensure authentication before database write
    const user = await ensureAuth();
    const resolvedPatientId = patientId || user.uid;

    // On first session creation for a custom patientId, register creator as initial owner
    if (resolvedPatientId !== user.uid) {
      try {
        await set(ref(db, `patientOwners/${resolvedPatientId}/${user.uid}`), true);
      } catch {}
    }

    const sessionDate = sessionData.date || new Date().toISOString().split("T")[0];
    const timestamp   = new Date().toISOString();
    const gamesPlayed = sessionData.gamesPlayed || 1;
    const timeSpent   = sessionData.timeSpent   || 0;

    // 2. Write session record
    await set(ref(db, `sessions/${resolvedPatientId}`), {
      date:        sessionDate,
      gamesPlayed: gamesPlayed,
      timeSpent:   timeSpent,
      engagement:  sessionData.engagement || 0,
      lastGame:    sessionData.lastGame   || "unknown",
      timestamp,
    });

    // 3. Write progress
    await set(ref(db, `progress/${resolvedPatientId}`), {
      _reminiscenceScore: sessionData.reminiscenceScore,
      _patternScore:      sessionData.patternScore,
      _avgScore:          adaptive.avgScore,
      difficulty:         adaptive.difficulty,
      adaptiveLevel:      adaptive.adaptiveLevel,
      lastUpdated:        timestamp,
    });

    // 4. Read existing engagement to merge, then write back
    const engSnap = await get(ref(db, `engagement/${resolvedPatientId}`));
    const existing = engSnap.val() || {
      _dailyScores: {},
      dailyActivity: {},
      weeklyTrend:   [],
      engagementLevel: "low",
    };

    const today     = existing.dailyActivity[sessionDate] || { sessions: 0, timeSpent: 0 };
    const todayScore= adaptive.avgScore;
    existing._dailyScores[sessionDate]   = todayScore;
    existing.dailyActivity[sessionDate]  = {
      sessions:  today.sessions  + gamesPlayed,
      timeSpent: today.timeSpent + timeSpent,
    };

    const todayObj = new Date(sessionDate);
    const weeklyTrend = Array.from({ length: 7 }, (_, i) => {
      const d   = new Date(todayObj);
      d.setDate(todayObj.getDate() - (6 - i));
      const key = d.toISOString().split("T")[0];
      return scoreToTrendWord(existing._dailyScores[key] || 0);
    });

    const totalSessions = Object.values(existing.dailyActivity)
      .reduce((sum, day) => sum + day.sessions, 0);
    const engagementLevel = computeEngagementLevel(totalSessions, adaptive.avgScore);

    await set(ref(db, `engagement/${resolvedPatientId}`), {
      _dailyScores:    existing._dailyScores,
      dailyActivity:   existing.dailyActivity,
      weeklyTrend,
      engagementLevel,
    });

    saveLocalCachedProgress(resolvedPatientId, adaptive);
    return { difficulty: adaptive.difficulty, adaptiveLevel: adaptive.adaptiveLevel, offline: false };
  } catch (networkErr) {
    // Fallback to offline queue on unexpected network failure
    console.warn("SmritiCare: Cloud save failed. Queuing session locally:", networkErr.message);
    enqueueOfflineSession({
      patientId: effectivePatientId,
      sessionData,
      adaptive,
      queuedAt: new Date().toISOString(),
    });
    saveLocalCachedProgress(effectivePatientId, adaptive);
    dispatchSyncEvent("offline-queued", getOfflineQueue().length);
    return { difficulty: adaptive.difficulty, adaptiveLevel: adaptive.adaptiveLevel, offline: true };
  }
}

// ═════════════════════════════════════════════════════════════════════════════
// API: getProgress (with offline cached fallback)
// ═════════════════════════════════════════════════════════════════════════════

/**
 * Fetches patient's adaptive difficulty — raw scores are never returned.
 * If offline, falls back to locally cached progress.
 *
 * @param {string} [patientId] — defaults to current authenticated UID
 * @returns {Promise<{ patientId: string, progress: { difficulty, adaptiveLevel, lastUpdated }, offline?: boolean }>}
 */
async function getProgress(patientId) {
  if (!navigator.onLine) {
    const cached = getLocalCachedProgress(patientId);
    if (cached) {
      return { patientId, progress: cached, offline: true };
    }
  }

  try {
    const user = await ensureAuth();
    const effectivePatientId = patientId || user.uid;

    const snap = await get(ref(db, `progress/${effectivePatientId}`));
    const raw  = snap.val();

    if (!raw) {
      const cached = getLocalCachedProgress(effectivePatientId);
      if (cached) return { patientId: effectivePatientId, progress: cached, offline: true };
      throw new Error(`No progress data found for patient: ${effectivePatientId}`);
    }

    const progress = {
      difficulty:    raw.difficulty,
      adaptiveLevel: raw.adaptiveLevel,
      lastUpdated:   raw.lastUpdated,
    };
    saveLocalCachedProgress(effectivePatientId, progress);

    return {
      patientId: effectivePatientId,
      progress,
      offline: false,
    };
  } catch (err) {
    const cached = getLocalCachedProgress(patientId);
    if (cached) {
      return { patientId, progress: cached, offline: true };
    }
    throw err;
  }
}

// ═════════════════════════════════════════════════════════════════════════════
// GAME HELPERS — call these from game.html
// ═════════════════════════════════════════════════════════════════════════════

/**
 * Call on game load to fetch the correct difficulty level.
 * Falls back to local cached progress or "medium" if no prior data exists.
 *
 * @param {string} patientId
 * @returns {Promise<{ difficulty: string, adaptiveLevel: number }>}
 */
async function initGameDifficulty(patientId) {
  try {
    const data = await getProgress(patientId);
    const { difficulty, adaptiveLevel } = data.progress;
    console.log(`SmritiCare: Difficulty → ${difficulty} (Level ${adaptiveLevel})${data.offline ? " [offline cache]" : ""}`);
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
 * @returns {Promise<{ difficulty: string, adaptiveLevel: number, offline?: boolean }>}
 */
async function onGameEnd(patientId, gameResult) {
  try {
    const result = await saveSession(patientId, gameResult);
    console.log("SmritiCare: Session saved. New difficulty:", result.difficulty, result.offline ? "[saved offline]" : "[cloud synced]");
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
  autoSyncOfflineSessions,
  getOfflineQueue,
  clearOfflineQueue,
};

// ─── Auto-expose on window for non-module game scripts ───────────────────────
window.SmritiCareGame = {
  auth,
  ensureAuth,
  saveSession,
  getProgress,
  initGameDifficulty,
  onGameEnd,
  autoSyncOfflineSessions,
  getOfflineQueue,
  clearOfflineQueue,
};

