/**
 * SmritiCare — Client-Side Firebase Integration for family-dashboard.html
 * ========================================================================
 * No Cloud Functions required. Reads directly from Firebase Realtime Database
 * and sanitizes all raw scores before rendering.
 * Requires Firebase Authentication (Anonymous) for secure DB access.
 *
 * HOW TO USE IN family-dashboard.html:
 *   Add before </body>:
 *   <script type="module" src="./dashboard-firebase.js"></script>
 *
 *   The script auto-initializes using the ?patientId= URL query parameter.
 *   Example: family-dashboard.html?patientId=patient_001
 *
 * REQUIRED HTML ELEMENTS (in your dashboard layout):
 *   id="engagement-level-badge"   — shows "HIGH" / "MODERATE" / "LOW"
 *   id="difficulty-badge"         — shows "hard" / "medium" / "easy"
 *   id="adaptive-level"           — shows "Level 3" / "Level 2" / "Level 1"
 *   id="daily-activity-table"     — <table> populated with date/sessions/time
 *   id="weekly-chart-container"   — container for 7-day trend bars
 */

import { initializeApp, getApps } from "https://www.gstatic.com/firebasejs/10.12.0/firebase-app.js";
import { getAuth, signInAnonymously, onAuthStateChanged } from "https://www.gstatic.com/firebasejs/10.12.0/firebase-auth.js";
import {
  getDatabase,
  ref,
  get,
  set,
  onValue,
  off,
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
    console.log("SmritiCare: Dashboard Anonymous auth active (UID:", user.uid, ")");
  })
  .catch((err) => {
    console.warn("SmritiCare: Dashboard Anonymous auth pending/failed:", err.message);
  });

// ═════════════════════════════════════════════════════════════════════════════
// API: getEngagementSummary  (score-sanitized)
// ═════════════════════════════════════════════════════════════════════════════

/**
 * Fetches engagement summary for a patient.
 * Strips all raw numeric scores before returning — mirrors the server response shape.
 *
 * @param {string} patientId
 * @returns {Promise<{
 *   patientId: string,
 *   engagement: {
 *     dailyActivity: { [date]: { sessions: number, timeSpent: number } },
 *     weeklyTrend:   string[],   // ["high","medium","low","none",...] — 7 items
 *     engagementLevel: string    // "high" | "moderate" | "low"
 *   }
 * }>}
 */
async function getEngagementSummary(patientId) {
  // Ensure authentication before database read
  const user = await ensureAuth();
  const effectivePatientId = patientId || user.uid;

  const snap = await get(ref(db, `engagement/${effectivePatientId}`));
  const raw  = snap.val();

  if (!raw) {
    throw new Error(`No engagement data found for patient: ${effectivePatientId}`);
  }

  // Strip internal _dailyScores and any score fields from dailyActivity
  const sanitizedDailyActivity = {};
  for (const [date, day] of Object.entries(raw.dailyActivity || {})) {
    sanitizedDailyActivity[date] = {
      sessions:  day.sessions,
      timeSpent: day.timeSpent,
    };
  }

  return {
    patientId: effectivePatientId,
    engagement: {
      dailyActivity:   sanitizedDailyActivity,
      weeklyTrend:     raw.weeklyTrend || [],     // already words
      engagementLevel: raw.engagementLevel || "low",
    },
  };
}

// ═════════════════════════════════════════════════════════════════════════════
// API: getProgress  (score-sanitized)
// ═════════════════════════════════════════════════════════════════════════════

/**
 * Fetches adaptive progress. Raw scores are never returned.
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
// REAL-TIME LISTENERS
// ═════════════════════════════════════════════════════════════════════════════

/**
 * Real-time listener for adaptive progress changes.
 * Waits for authentication before attaching listener to prevent PERMISSION_DENIED.
 * Callback receives sanitized data (no raw scores).
 *
 * @param {string}   patientId
 * @param {function} callback  — called with { difficulty, adaptiveLevel, lastUpdated }
 * @returns {function} unsubscribe — call to stop listening
 */
function listenToProgress(patientId, callback) {
  let progressRef = null;
  let active = true;

  ensureAuth().then(async (user) => {
    if (!active) return;
    const effectivePatientId = patientId || user.uid;

    progressRef = ref(db, `progress/${effectivePatientId}`);

    onValue(progressRef, (snapshot) => {
      const raw = snapshot.val();
      if (!raw) return;
      callback({
        difficulty:    raw.difficulty,
        adaptiveLevel: raw.adaptiveLevel,
        lastUpdated:   raw.lastUpdated,
      });
    }, (err) => {
      console.error("SmritiCare: Real-time progress error:", err);
    });
  }).catch((err) => {
    console.error("SmritiCare: Auth failed before listening to progress:", err);
  });

  return () => {
    active = false;
    if (progressRef) off(progressRef);
  };
}

/**
 * Real-time listener for engagement updates.
 * Waits for authentication before attaching listener to prevent PERMISSION_DENIED.
 * Callback receives sanitized data (no raw scores).
 *
 * @param {string}   patientId
 * @param {function} callback  — called with { dailyActivity, weeklyTrend, engagementLevel }
 * @returns {function} unsubscribe
 */
function listenToEngagement(patientId, callback) {
  let engagementRef = null;
  let active = true;

  ensureAuth().then(async (user) => {
    if (!active) return;
    const effectivePatientId = patientId || user.uid;

    engagementRef = ref(db, `engagement/${effectivePatientId}`);

    onValue(engagementRef, (snapshot) => {
      const raw = snapshot.val();
      if (!raw) return;

      // Sanitize dailyActivity — strip any score fields
      const sanitizedDailyActivity = {};
      for (const [date, day] of Object.entries(raw.dailyActivity || {})) {
        sanitizedDailyActivity[date] = {
          sessions:  day.sessions,
          timeSpent: day.timeSpent,
        };
      }

      callback({
        dailyActivity:   sanitizedDailyActivity,
        weeklyTrend:     raw.weeklyTrend     || [],
        engagementLevel: raw.engagementLevel || "low",
      });
    }, (err) => {
      console.error("SmritiCare: Real-time engagement error:", err);
    });
  }).catch((err) => {
    console.error("SmritiCare: Auth failed before listening to engagement:", err);
  });

  return () => {
    active = false;
    if (engagementRef) off(engagementRef);
  };
}

// ═════════════════════════════════════════════════════════════════════════════
// DASHBOARD RENDERER  — call initFamilyDashboard() on page load
// ═════════════════════════════════════════════════════════════════════════════

/**
 * Initializes the family dashboard for a given patient.
 * Renders all UI elements and subscribes to real-time updates.
 *
 * Called automatically at bottom of this file using ?patientId= URL param.
 *
 * @param {string} [patientId] — defaults to current authenticated UID
 */
async function initFamilyDashboard(patientId) {
  // ── Ensure authentication before reads ──
  const user = await ensureAuth();
  const effectivePatientId = patientId || user.uid;
  console.log("SmritiCare: Initializing dashboard for patient:", effectivePatientId);

  try {
    // ── Fetch initial data (one-shot) ──
    const data = await getEngagementSummary(effectivePatientId);
    const { dailyActivity, weeklyTrend, engagementLevel } = data.engagement;

    // ── Engagement level badge ──────────────────────────────────────────────
    const badge = document.getElementById("engagement-level-badge");
    if (badge) {
      badge.textContent  = engagementLevel.toUpperCase();
      badge.className    = `badge badge-${engagementLevel}`;
    }

    // ── Weekly trend bars ───────────────────────────────────────────────────
    const chartContainer = document.getElementById("weekly-chart-container");
    if (chartContainer) {
      const dayLabels = ["6d ago", "5d ago", "4d ago", "3d ago", "2d ago", "Yesterday", "Today"];
      const heightMap  = { "high": "100%", "medium": "65%", "low": "35%", "none": "5%" };
      const colorMap   = { "high": "#22c55e", "medium": "#f59e0b", "low": "#ef4444", "none": "#e5e7eb" };

      chartContainer.innerHTML = weeklyTrend.map((word, i) => `
        <div style="display:flex;flex-direction:column;align-items:center;flex:1;gap:4px;">
          <div style="
            width:100%;
            height:${heightMap[word] || "5%"};
            background:${colorMap[word] || "#e5e7eb"};
            border-radius:4px 4px 0 0;
            min-height:4px;
          " title="${word}"></div>
          <span style="font-size:0.65rem;color:#6b7280;">${dayLabels[i]}</span>
        </div>
      `).join("");
    }

    // ── Daily activity table ────────────────────────────────────────────────
    const tableEl = document.getElementById("daily-activity-table");
    if (tableEl) {
      const rows = Object.entries(dailyActivity)
        .sort(([a], [b]) => b.localeCompare(a))   // Newest first
        .map(([date, activity]) => `
          <tr>
            <td>${date}</td>
            <td>${activity.sessions}</td>
            <td>${Math.round(activity.timeSpent / 60)} min</td>
          </tr>
        `)
        .join("");
      tableEl.innerHTML = `
        <thead><tr><th>Date</th><th>Sessions</th><th>Time</th></tr></thead>
        <tbody>${rows || "<tr><td colspan='3'>No activity yet</td></tr>"}</tbody>
      `;
    }

  } catch (err) {
    console.warn("SmritiCare: Engagement data unavailable:", err.message);
  }

  // ── Real-time: progress updates ─────────────────────────────────────────
  listenToProgress(effectivePatientId, (progress) => {
    const diffEl  = document.getElementById("difficulty-badge");
    const levelEl = document.getElementById("adaptive-level");

    if (diffEl)  diffEl.textContent  = progress.difficulty;
    if (levelEl) levelEl.textContent = `Level ${progress.adaptiveLevel}`;

    console.log("SmritiCare: [realtime] Progress →", progress.difficulty, `(Level ${progress.adaptiveLevel})`);
  });

  // ── Real-time: engagement updates ────────────────────────────────────────
  listenToEngagement(effectivePatientId, (engagement) => {
    // Update badge
    const badge = document.getElementById("engagement-level-badge");
    if (badge) {
      badge.textContent = engagement.engagementLevel.toUpperCase();
      badge.className   = `badge badge-${engagement.engagementLevel}`;
    }

    // Re-render chart with live data
    const chartContainer = document.getElementById("weekly-chart-container");
    if (chartContainer) {
      const dayLabels = ["6d ago", "5d ago", "4d ago", "3d ago", "2d ago", "Yesterday", "Today"];
      const heightMap  = { "high": "100%", "medium": "65%", "low": "35%", "none": "5%" };
      const colorMap   = { "high": "#22c55e", "medium": "#f59e0b", "low": "#ef4444", "none": "#e5e7eb" };

      chartContainer.innerHTML = engagement.weeklyTrend.map((word, i) => `
        <div style="display:flex;flex-direction:column;align-items:center;flex:1;gap:4px;">
          <div style="
            width:100%;
            height:${heightMap[word] || "5%"};
            background:${colorMap[word] || "#e5e7eb"};
            border-radius:4px 4px 0 0;
            min-height:4px;
          " title="${word}"></div>
          <span style="font-size:0.65rem;color:#6b7280;">${dayLabels[i]}</span>
        </div>
      `).join("");
    }

    console.log("SmritiCare: [realtime] Engagement →", engagement.engagementLevel);
  });

  console.log("SmritiCare: Dashboard ready.");
}

// ─── Auto-init from URL param ────────────────────────────────────────────────
const urlParams = new URLSearchParams(window.location.search);
const _patientId = urlParams.get("patientId") || null;
initFamilyDashboard(_patientId);

/**
 * Deliberately authorize a new family member UID for a patient.
 * Calls the Cloud Function endpoint with caller's verified Firebase ID token.
 *
 * @param {string} patientId
 * @param {string} newMemberUid
 * @returns {Promise<Object>}
 */
async function addFamilyMember(patientId, newMemberUid) {
  const user = await ensureAuth();
  const token = await user.getIdToken();
  const res = await fetch("https://us-central1-smriticare-sc144.cloudfunctions.net/api/api/add-family-member", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "Authorization": `Bearer ${token}`
    },
    body: JSON.stringify({ patientId, newMemberUid })
  });
  if (!res.ok) {
    const err = await res.json();
    throw new Error(err.error || "Failed to add family member");
  }
  return await res.json();
}

// ─── Exports ─────────────────────────────────────────────────────────────────
export {
  auth,
  ensureAuth,
  getEngagementSummary,
  getProgress,
  listenToProgress,
  listenToEngagement,
  initFamilyDashboard,
  addFamilyMember,
};

// ─── Auto-expose on window ───────────────────────────────────────────────────
window.SmritiCareDashboard = {
  auth,
  ensureAuth,
  getEngagementSummary,
  getProgress,
  listenToProgress,
  listenToEngagement,
  initFamilyDashboard,
  addFamilyMember,
};
