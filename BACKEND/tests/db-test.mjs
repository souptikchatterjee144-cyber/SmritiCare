/**
 * SmritiCare — Live Firebase Realtime Database Integration Test
 * =============================================================
 * Mirrors exactly what firebase-config.js does in the browser:
 *  1. Initializes Firebase with real project config
 *  2. Runs the adaptive engine with test data
 *  3. Calls saveSession() — writes sessions/, progress/, engagement/
 *  4. Calls getProgress()  — reads back and checks score sanitization
 *  5. Reads raw DB to confirm _internal fields are stored but not exposed
 *  6. Prints a full test report
 */

import { initializeApp }        from "firebase/app";
import { getDatabase, ref, set, get, update } from "firebase/database";

// ─── Real Firebase Config (smriticare-sc144) ─────────────────────────────────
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
const db  = getDatabase(app);

// ─── Adaptive Engine (identical to firebase-config.js) ───────────────────────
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

// ─── saveSession (identical logic to firebase-config.js) ─────────────────────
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
    date: sessionDate, gamesPlayed, timeSpent,
    engagement: sessionData.engagement || 0,
    lastGame:   sessionData.lastGame   || "unknown",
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
  const existing = engSnap.val() || { _dailyScores: {}, dailyActivity: {}, weeklyTrend: [], engagementLevel: "low" };

  existing._dailyScores[sessionDate]  = adaptive.avgScore;
  existing.dailyActivity[sessionDate] = {
    sessions:  (existing.dailyActivity[sessionDate]?.sessions  || 0) + gamesPlayed,
    timeSpent: (existing.dailyActivity[sessionDate]?.timeSpent || 0) + timeSpent,
  };

  const todayObj = new Date(sessionDate);
  const weeklyTrend = Array.from({ length: 7 }, (_, i) => {
    const d = new Date(todayObj); d.setDate(todayObj.getDate() - (6 - i));
    return scoreToTrendWord(existing._dailyScores[d.toISOString().split("T")[0]] || 0);
  });

  const totalSessions = Object.values(existing.dailyActivity).reduce((s, d) => s + d.sessions, 0);
  await set(ref(db, `engagement/${patientId}`), {
    _dailyScores: existing._dailyScores,
    dailyActivity: existing.dailyActivity,
    weeklyTrend,
    engagementLevel: computeEngagementLevel(totalSessions, adaptive.avgScore),
  });

  return { difficulty: adaptive.difficulty, adaptiveLevel: adaptive.adaptiveLevel };
}

// ─── getProgress (identical to firebase-config.js) ───────────────────────────
async function getProgress(patientId) {
  const snap = await get(ref(db, `progress/${patientId}`));
  const raw  = snap.val();
  if (!raw) throw new Error(`No progress for ${patientId}`);
  return {
    patientId,
    progress: { difficulty: raw.difficulty, adaptiveLevel: raw.adaptiveLevel, lastUpdated: raw.lastUpdated },
  };
}

// ═════════════════════════════════════════════════════════════════════════════
// TEST RUNNER
// ═════════════════════════════════════════════════════════════════════════════

const PASS = "✅ PASS";
const FAIL = "❌ FAIL";

function assert(condition, label, detail = "") {
  const status = condition ? PASS : FAIL;
  console.log(`  ${status}  ${label}${detail ? " — " + detail : ""}`);
  if (!condition) process.exitCode = 1;
}

async function runTests() {
  console.log("\n══════════════════════════════════════════════════════");
  console.log("  SmritiCare — Firebase Realtime Database Live Test");
  console.log("══════════════════════════════════════════════════════\n");

  const patientId = "test_patient_001";

  // ── Test 1: High scorer → hard difficulty ──────────────────────────────
  console.log("▶ Test 1: High scorer (reminiscenceScore=8.5, patternScore=9.0)");
  console.log("  Expected: difficulty=hard, adaptiveLevel=3\n");
  try {
    const result = await saveSession(patientId, {
      date: "2026-09-10",
      gamesPlayed: 2,
      timeSpent: 900,
      engagement: 0.9,
      lastGame: "reminiscence",
      reminiscenceScore: 8.5,
      patternScore: 9.0,
    });
    assert(result.difficulty    === "hard", "difficulty is 'hard'",   `got: "${result.difficulty}"`);
    assert(result.adaptiveLevel === 3,      "adaptiveLevel is 3",     `got: ${result.adaptiveLevel}`);

    // Verify score sanitization in getProgress
    const progressData = await getProgress(patientId);
    assert(!("_reminiscenceScore" in progressData.progress), "getProgress hides _reminiscenceScore");
    assert(!("_patternScore"      in progressData.progress), "getProgress hides _patternScore");
    assert(!("_avgScore"          in progressData.progress), "getProgress hides _avgScore");
    assert( "difficulty"          in progressData.progress,  "getProgress includes difficulty");
    assert( "adaptiveLevel"       in progressData.progress,  "getProgress includes adaptiveLevel");
    assert( "lastUpdated"         in progressData.progress,  "getProgress includes lastUpdated");

    // Verify raw DB has internal fields (they should be stored but not returned by getProgress)
    const rawSnap = await get(ref(db, `progress/${patientId}`));
    const rawData = rawSnap.val();
    assert("_reminiscenceScore" in rawData, "DB stores _reminiscenceScore internally",  `value: ${rawData._reminiscenceScore}`);
    assert("_avgScore"          in rawData, "DB stores _avgScore internally",            `value: ${rawData._avgScore}`);
  } catch (err) {
    console.log(`  ${FAIL}  Test 1 threw an error: ${err.message}`);
    process.exitCode = 1;
  }

  // ── Test 2: Medium scorer → medium difficulty ──────────────────────────
  console.log("\n▶ Test 2: Medium scorer (reminiscenceScore=6.0, patternScore=5.5)");
  console.log("  Expected: difficulty=medium, adaptiveLevel=2\n");
  try {
    const result = await saveSession(patientId, {
      gamesPlayed: 1, timeSpent: 600, engagement: 0.6,
      lastGame: "pattern-match",
      reminiscenceScore: 6.0, patternScore: 5.5,
    });
    assert(result.difficulty    === "medium", "difficulty is 'medium'", `got: "${result.difficulty}"`);
    assert(result.adaptiveLevel === 2,        "adaptiveLevel is 2",     `got: ${result.adaptiveLevel}`);
  } catch (err) {
    console.log(`  ${FAIL}  Test 2 threw: ${err.message}`);
    process.exitCode = 1;
  }

  // ── Test 3: Low scorer → easy difficulty ──────────────────────────────
  console.log("\n▶ Test 3: Low scorer (reminiscenceScore=3.0, patternScore=4.0)");
  console.log("  Expected: difficulty=easy, adaptiveLevel=1\n");
  try {
    const result = await saveSession(patientId, {
      gamesPlayed: 1, timeSpent: 300, engagement: 0.4,
      lastGame: "word-recall",
      reminiscenceScore: 3.0, patternScore: 4.0,
    });
    assert(result.difficulty    === "easy", "difficulty is 'easy'", `got: "${result.difficulty}"`);
    assert(result.adaptiveLevel === 1,      "adaptiveLevel is 1",   `got: ${result.adaptiveLevel}`);
  } catch (err) {
    console.log(`  ${FAIL}  Test 3 threw: ${err.message}`);
    process.exitCode = 1;
  }

  // ── Test 4: Verify engagement data shape ──────────────────────────────
  console.log("\n▶ Test 4: Verify engagement data — weeklyTrend uses words, not numbers\n");
  try {
    const engSnap = await get(ref(db, `engagement/${patientId}`));
    const eng     = engSnap.val();
    const validWords = ["high", "medium", "low", "none"];

    assert(Array.isArray(eng.weeklyTrend),        "weeklyTrend is an array");
    assert(eng.weeklyTrend.length === 7,          "weeklyTrend has 7 entries",  `got: ${eng.weeklyTrend.length}`);
    assert(eng.weeklyTrend.every(w => validWords.includes(w)), "all weeklyTrend entries are words", `got: [${eng.weeklyTrend.join(", ")}]`);
    assert(["high","moderate","low"].includes(eng.engagementLevel), "engagementLevel is a valid word", `got: "${eng.engagementLevel}"`);

    // dailyActivity must NOT have a "score" field
    const hasScoreField = Object.values(eng.dailyActivity || {}).some(d => "score" in d);
    assert(!hasScoreField, "dailyActivity entries have NO raw score field");

    console.log("\n  📊 Full engagement data written to DB:");
    console.log("     weeklyTrend:    ", eng.weeklyTrend);
    console.log("     engagementLevel:", eng.engagementLevel);
    console.log("     dailyActivity:  ", JSON.stringify(eng.dailyActivity, null, 2).replace(/\n/g, "\n     "));
  } catch (err) {
    console.log(`  ${FAIL}  Test 4 threw: ${err.message}`);
    process.exitCode = 1;
  }

  // ── Test 5: window.SmritiCareGame simulation ──────────────────────────
  console.log("\n▶ Test 5: Simulate window.SmritiCareGame.onGameEnd() call\n");
  console.log("  (This is what game.html calls after a game ends)\n");
  try {
    // Simulate the exact call the user would make in browser console
    const gameResult = {
      gamesPlayed: 3, timeSpent: 1800, engagement: 0.85,
      lastGame: "reminiscence",
      reminiscenceScore: 8.2, patternScore: 7.5,
    };
    const result = await saveSession(patientId, gameResult);
    assert(result.difficulty    === "hard", "onGameEnd simulation → difficulty: hard", `got: "${result.difficulty}"`);
    assert(result.adaptiveLevel === 3,      "onGameEnd simulation → adaptiveLevel: 3", `got: ${result.adaptiveLevel}`);

    // Read back sessions to confirm write
    const sessSnap = await get(ref(db, `sessions/${patientId}`));
    const sess     = sessSnap.val();
    assert(sess.lastGame    === "reminiscence", "sessions/{patientId}.lastGame saved",    `got: "${sess.lastGame}"`);
    assert(sess.gamesPlayed === 3,             "sessions/{patientId}.gamesPlayed saved", `got: ${sess.gamesPlayed}`);
  } catch (err) {
    console.log(`  ${FAIL}  Test 5 threw: ${err.message}`);
    process.exitCode = 1;
  }

  // ── Summary ───────────────────────────────────────────────────────────
  console.log("\n══════════════════════════════════════════════════════");
  console.log("  Firebase Console → Realtime Database:");
  console.log("  https://console.firebase.google.com/project/smriticare-sc144/database/smriticare-sc144-default-rtdb/data");
  console.log("  Node: sessions/test_patient_001");
  console.log("        progress/test_patient_001");
  console.log("        engagement/test_patient_001");
  console.log("══════════════════════════════════════════════════════\n");

  process.exit(process.exitCode || 0);
}

runTests().catch(err => {
  console.error("\n❌ FATAL ERROR:", err.message);
  process.exit(1);
});
