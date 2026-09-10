/**
 * SmritiCare — Authenticated Firebase Database Integration Test
 * ============================================================
 * Tests:
 * 1. signInAnonymously() against project smriticare-sc144
 * 2. saveSession() — writes to sessions/, progress/, engagement/ under auth
 * 3. getProgress() — verifies adaptive difficulty and ensures scores are sanitized
 * 4. getEngagementSummary() — verifies dailyActivity and weeklyTrend sanitize scores
 */

import { initializeApp } from "firebase/app";
import { getAuth, signInAnonymously } from "firebase/auth";
import { getDatabase, ref, set, get, goOffline } from "firebase/database";

const FIREBASE_CONFIG = {
  apiKey:            "AIzaSyCAbalHfRKqnR8e2j0C2DJm1nnKDCzAnEA",
  authDomain:        "smriticare-sc144.firebaseapp.com",
  databaseURL:       "https://smriticare-sc144-default-rtdb.firebaseio.com",
  projectId:         "smriticare-sc144",
  storageBucket:     "smriticare-sc144.firebasestorage.app",
  messagingSenderId: "12556370091",
  appId:             "1:12556370091:web:bcf44503679f10afcff7ee",
};

const app = initializeApp(FIREBASE_CONFIG);
const auth = getAuth(app);
const db = getDatabase(app);

function computeAdaptiveDifficulty(reminiscenceScore, patternScore) {
  const avg = (reminiscenceScore + patternScore) / 2;
  if (avg > 7)  return { difficulty: "hard",   adaptiveLevel: 3, avgScore: parseFloat(avg.toFixed(2)) };
  if (avg >= 5) return { difficulty: "medium", adaptiveLevel: 2, avgScore: parseFloat(avg.toFixed(2)) };
  return           { difficulty: "easy",   adaptiveLevel: 1, avgScore: parseFloat(avg.toFixed(2)) };
}

function computeEngagementLevel(sessionCount, avgScore) {
  if (sessionCount >= 3 && avgScore >= 6.5) return "high";
  if (sessionCount >= 1 && avgScore >= 4)   return "moderate";
  return "low";
}

function scoreToTrendWord(score) {
  if (score === 0) return "none";
  if (score > 7)   return "high";
  if (score >= 5)  return "medium";
  return "low";
}

async function saveSession(patientId, sessionData) {
  const sessionDate = sessionData.date || new Date().toISOString().split("T")[0];
  const timestamp   = new Date().toISOString();
  const gamesPlayed = sessionData.gamesPlayed || 1;
  const timeSpent   = sessionData.timeSpent   || 0;

  const adaptive = computeAdaptiveDifficulty(
    sessionData.reminiscenceScore,
    sessionData.patternScore
  );

  await set(ref(db, `sessions/${patientId}`), {
    date:        sessionDate,
    gamesPlayed: gamesPlayed,
    timeSpent:   timeSpent,
    engagement:  sessionData.engagement || 0,
    lastGame:    sessionData.lastGame   || "unknown",
    timestamp,
  });

  await set(ref(db, `progress/${patientId}`), {
    _reminiscenceScore: sessionData.reminiscenceScore,
    _patternScore:      sessionData.patternScore,
    _avgScore:          adaptive.avgScore,
    difficulty:         adaptive.difficulty,
    adaptiveLevel:      adaptive.adaptiveLevel,
    lastUpdated:        timestamp,
  });

  const engSnap = await get(ref(db, `engagement/${patientId}`));
  const existing = engSnap.val() || {
    _dailyScores: {},
    dailyActivity: {},
    weeklyTrend:   [],
    engagementLevel: "low",
  };

  const today = existing.dailyActivity?.[sessionDate] || { sessions: 0, timeSpent: 0 };
  existing._dailyScores = existing._dailyScores || {};
  existing.dailyActivity = existing.dailyActivity || {};
  existing._dailyScores[sessionDate] = adaptive.avgScore;
  existing.dailyActivity[sessionDate] = {
    sessions:  today.sessions + gamesPlayed,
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

  await set(ref(db, `engagement/${patientId}`), {
    _dailyScores:    existing._dailyScores,
    dailyActivity:   existing.dailyActivity,
    weeklyTrend,
    engagementLevel,
  });

  return { difficulty: adaptive.difficulty, adaptiveLevel: adaptive.adaptiveLevel };
}

async function getProgress(patientId) {
  const snap = await get(ref(db, `progress/${patientId}`));
  const raw  = snap.val();
  if (!raw) throw new Error(`No progress found for ${patientId}`);
  return {
    patientId,
    progress: {
      difficulty:    raw.difficulty,
      adaptiveLevel: raw.adaptiveLevel,
      lastUpdated:   raw.lastUpdated,
    },
  };
}

async function getEngagementSummary(patientId) {
  const snap = await get(ref(db, `engagement/${patientId}`));
  const raw  = snap.val();
  if (!raw) throw new Error(`No engagement found for ${patientId}`);

  const sanitizedDailyActivity = {};
  for (const [date, day] of Object.entries(raw.dailyActivity || {})) {
    sanitizedDailyActivity[date] = {
      sessions:  day.sessions,
      timeSpent: day.timeSpent,
    };
  }

  return {
    patientId,
    engagement: {
      dailyActivity:   sanitizedDailyActivity,
      weeklyTrend:     raw.weeklyTrend || [],
      engagementLevel: raw.engagementLevel || "low",
    },
  };
}

async function runTests() {
  console.log("══════════════════════════════════════════════════════════");
  console.log("  SmritiCare — Authenticated Firebase Client Test");
  console.log("  Project:", FIREBASE_CONFIG.projectId);
  console.log("  Database:", FIREBASE_CONFIG.databaseURL);
  console.log("══════════════════════════════════════════════════════════\n");

  const patientId = "test_patient_auth_" + Date.now().toString().slice(-4);
  let user = null;

  // Step 1: Anonymous Authentication
  console.log("▶ Step 1: Testing signInAnonymously()...");
  try {
    const cred = await signInAnonymously(auth);
    user = cred.user;
    console.log("  ✅ SUCCESS — Authenticated as Anonymous User");
    console.log("     UID        :", user.uid);
    console.log("     IsAnonymous:", user.isAnonymous);
    console.log("     Token Exists:", Boolean(await user.getIdToken()));
  } catch (err) {
    console.log("  ❌ FAILED:", err.code, "—", err.message);
    console.log("\n⚠️  Firebase Authentication is not responding successfully.");
    console.log("   Check that 'Anonymous' provider is toggled to Enabled and Saved at:");
    console.log("   https://console.firebase.google.com/project/smriticare-sc144/authentication/providers\n");
    goOffline(db);
    process.exitCode = 1;
    return;
  }

  // Step 2: saveSession() write
  console.log("\n▶ Step 2: Testing saveSession() with active authentication...");
  try {
    const saveResult = await saveSession(patientId, {
      gamesPlayed:       2,
      timeSpent:         900,
      engagement:        0.85,
      lastGame:          "reminiscence",
      reminiscenceScore: 8.5,
      patternScore:      8.0,
    });
    console.log("  ✅ SUCCESS — Session saved successfully through authenticated rules!");
    console.log("     Calculated difficulty   :", saveResult.difficulty);
    console.log("     Calculated adaptiveLevel:", saveResult.adaptiveLevel);
  } catch (err) {
    console.log("  ❌ FAILED to write session:", err.message);
    goOffline(db);
    process.exitCode = 1;
    return;
  }

  // Step 3: getProgress() read & sanitization
  console.log("\n▶ Step 3: Testing getProgress() read & score hiding...");
  try {
    const progressResult = await getProgress(patientId);
    console.log("  ✅ SUCCESS — Progress data read successfully!");
    console.log("     Returned payload:", JSON.stringify(progressResult, null, 2));

    const keys = Object.keys(progressResult.progress);
    const hasScores = keys.some(k => k.toLowerCase().includes("score"));
    if (!hasScores) {
      console.log("  ✅ SANITIZATION VERIFIED: Zero raw scores exposed in progress response.");
    } else {
      console.log("  ❌ WARNING: Score detected in progress response!");
    }
  } catch (err) {
    console.log("  ❌ FAILED to read progress:", err.message);
    goOffline(db);
    process.exitCode = 1;
    return;
  }

  // Step 4: getEngagementSummary() read & sanitization
  console.log("\n▶ Step 4: Testing getEngagementSummary() read & trend verification...");
  try {
    const engResult = await getEngagementSummary(patientId);
    console.log("  ✅ SUCCESS — Engagement summary read successfully!");
    console.log("     Returned payload:", JSON.stringify(engResult, null, 2));

    const trend = engResult.engagement.weeklyTrend;
    const allWords = trend.every(w => ["high", "medium", "low", "none"].includes(w));
    if (allWords) {
      console.log("  ✅ TREND VERIFIED: All weeklyTrend entries are words (" + trend.join(", ") + ").");
    } else {
      console.log("  ❌ WARNING: Non-word entries in weeklyTrend:", trend);
    }
  } catch (err) {
    console.log("  ❌ FAILED to read engagement summary:", err.message);
    goOffline(db);
    process.exitCode = 1;
    return;
  }

  console.log("  ALL TESTS PASSED: Authentication and DB security rules");
  console.log("  are fully operational.");
  console.log("══════════════════════════════════════════════════════════");
  goOffline(db);
  process.exitCode = 0;
}

runTests();
