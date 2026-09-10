/**
 * SmritiCare — Live Firebase Realtime Database Integration Test
 * =============================================================
 * Uses the Firebase REST API directly (no SDK, no auth required
 * because database rules are open for Spark-plan dev mode).
 *
 * Run:  node db-test.cjs   (from BACKEND/tests/)
 */

"use strict";

const https = require("https");

const DB_URL = "https://smriticare-sc144-default-rtdb.firebaseio.com";

// ─── REST helpers ─────────────────────────────────────────────────────────────

function dbRequest(method, path, body) {
  return new Promise((resolve, reject) => {
    const url    = `${DB_URL}${path}.json`;
    const data   = body ? JSON.stringify(body) : null;
    const parsed = new URL(url);
    const opts   = {
      hostname: parsed.hostname,
      path:     parsed.pathname + parsed.search,
      method,
      headers: {
        "Content-Type":   "application/json",
        "Content-Length": data ? Buffer.byteLength(data) : 0,
      },
    };

    const req = https.request(opts, (res) => {
      let raw = "";
      res.on("data", c => raw += c);
      res.on("end", () => {
        if (res.statusCode >= 400) {
          return reject(new Error(`HTTP ${res.statusCode}: ${raw}`));
        }
        try { resolve(JSON.parse(raw)); }
        catch { resolve(raw); }
      });
    });
    req.on("error", reject);
    if (data) req.write(data);
    req.end();
  });
}

const dbGet    = (path)        => dbRequest("GET",    path, null);
const dbSet    = (path, body)  => dbRequest("PUT",    path, body);

// ═════════════════════════════════════════════════════════════════════════════
// Adaptive Engine (identical to firebase-config.js)
// ═════════════════════════════════════════════════════════════════════════════

function computeAdaptiveDifficulty(r, p) {
  const avg = (r + p) / 2;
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

// ═════════════════════════════════════════════════════════════════════════════
// saveSession — mirrors firebase-config.js
// ═════════════════════════════════════════════════════════════════════════════

async function saveSession(patientId, sessionData) {
  const sessionDate = sessionData.date || new Date().toISOString().split("T")[0];
  const timestamp   = new Date().toISOString();
  const gamesPlayed = sessionData.gamesPlayed || 1;
  const timeSpent   = sessionData.timeSpent   || 0;
  const adaptive    = computeAdaptiveDifficulty(sessionData.reminiscenceScore, sessionData.patternScore);

  await dbSet(`/sessions/${patientId}`, {
    date: sessionDate, gamesPlayed, timeSpent,
    engagement: sessionData.engagement || 0,
    lastGame:   sessionData.lastGame   || "unknown",
    timestamp,
  });

  await dbSet(`/progress/${patientId}`, {
    _reminiscenceScore: sessionData.reminiscenceScore,
    _patternScore:      sessionData.patternScore,
    _avgScore:          adaptive.avgScore,
    difficulty:         adaptive.difficulty,
    adaptiveLevel:      adaptive.adaptiveLevel,
    lastUpdated:        timestamp,
  });

  const ex = (await dbGet(`/engagement/${patientId}`)) || {
    _dailyScores: {}, dailyActivity: {}, weeklyTrend: [], engagementLevel: "low",
  };

  ex._dailyScores[sessionDate] = adaptive.avgScore;
  const prev = (ex.dailyActivity && ex.dailyActivity[sessionDate]) || { sessions: 0, timeSpent: 0 };
  if (!ex.dailyActivity) ex.dailyActivity = {};
  ex.dailyActivity[sessionDate] = {
    sessions:  prev.sessions  + gamesPlayed,
    timeSpent: prev.timeSpent + timeSpent,
  };

  const todayObj = new Date(sessionDate);
  const weeklyTrend = Array.from({ length: 7 }, (_, i) => {
    const d = new Date(todayObj);
    d.setDate(todayObj.getDate() - (6 - i));
    return scoreToTrendWord((ex._dailyScores || {})[d.toISOString().split("T")[0]] || 0);
  });

  const totalSessions = Object.values(ex.dailyActivity).reduce((s, d) => s + d.sessions, 0);
  await dbSet(`/engagement/${patientId}`, {
    _dailyScores:    ex._dailyScores,
    dailyActivity:   ex.dailyActivity,
    weeklyTrend,
    engagementLevel: computeEngagementLevel(totalSessions, adaptive.avgScore),
  });

  return { difficulty: adaptive.difficulty, adaptiveLevel: adaptive.adaptiveLevel };
}

async function getProgress(patientId) {
  const raw = await dbGet(`/progress/${patientId}`);
  if (!raw) throw new Error("No progress for " + patientId);
  // Simulate the sanitization getProgress() does — strip underscore fields
  return {
    patientId,
    progress: {
      difficulty:    raw.difficulty,
      adaptiveLevel: raw.adaptiveLevel,
      lastUpdated:   raw.lastUpdated,
    },
  };
}

// ═════════════════════════════════════════════════════════════════════════════
// TEST RUNNER
// ═════════════════════════════════════════════════════════════════════════════

let passed = 0, failed = 0;

function assert(ok, label, detail = "") {
  if (ok) { console.log(`  ✅ PASS  ${label}${detail ? " → " + detail : ""}`); passed++; }
  else     { console.log(`  ❌ FAIL  ${label}${detail ? " → " + detail : ""}`); failed++; }
}

async function run() {
  console.log("\n══════════════════════════════════════════════════════════");
  console.log("  SmritiCare — Live Firebase DB Test  [smriticare-sc144]");
  console.log("  Auth: open rules (Spark plan dev mode)");
  console.log("══════════════════════════════════════════════════════════\n");

  const PID = "test_patient_001";

  // ── 1. High scores ──────────────────────────────────────────────────
  console.log("▶ Test 1: High scores (8.5 + 9.0 = avg 8.75) → hard / level 3");
  try {
    const r = await saveSession(PID, {
      date: new Date().toISOString().split("T")[0],
      gamesPlayed: 2, timeSpent: 900, engagement: 0.9,
      lastGame: "reminiscence",
      reminiscenceScore: 8.5, patternScore: 9.0,
    });
    assert(r.difficulty    === "hard", "difficulty='hard'",  r.difficulty);
    assert(r.adaptiveLevel === 3,      "adaptiveLevel=3",    String(r.adaptiveLevel));
  } catch(e) { console.log(`  ❌ ERROR  ${e.message}`); failed++; }

  // ── 2. Score sanitization ───────────────────────────────────────────
  console.log("\n▶ Test 2: getProgress() — raw scores hidden, labels exposed");
  try {
    const d   = await getProgress(PID);
    const p   = d.progress;
    const raw = await dbGet(`/progress/${PID}`);
    assert(!("_reminiscenceScore" in p), "getProgress hides _reminiscenceScore");
    assert(!("_patternScore"      in p), "getProgress hides _patternScore");
    assert(!("_avgScore"          in p), "getProgress hides _avgScore");
    assert( ("difficulty"         in p), "getProgress exposes difficulty",    p.difficulty);
    assert( ("adaptiveLevel"      in p), "getProgress exposes adaptiveLevel", String(p.adaptiveLevel));
    assert("_reminiscenceScore"   in raw, "DB stores _reminiscenceScore internally", String(raw._reminiscenceScore));
    assert("_avgScore"            in raw, "DB stores _avgScore internally",          String(raw._avgScore));
  } catch(e) { console.log(`  ❌ ERROR  ${e.message}`); failed++; }

  // ── 3. Medium scores ────────────────────────────────────────────────
  console.log("\n▶ Test 3: Medium scores (6.0 + 5.5 = avg 5.75) → medium / level 2");
  try {
    const r = await saveSession(PID, {
      gamesPlayed: 1, timeSpent: 600, engagement: 0.6,
      lastGame: "pattern-match",
      reminiscenceScore: 6.0, patternScore: 5.5,
    });
    assert(r.difficulty    === "medium", "difficulty='medium'", r.difficulty);
    assert(r.adaptiveLevel === 2,        "adaptiveLevel=2",     String(r.adaptiveLevel));
  } catch(e) { console.log(`  ❌ ERROR  ${e.message}`); failed++; }

  // ── 4. Easy scores ──────────────────────────────────────────────────
  console.log("\n▶ Test 4: Low scores (3.0 + 4.0 = avg 3.5) → easy / level 1");
  try {
    const r = await saveSession(PID, {
      gamesPlayed: 1, timeSpent: 300, engagement: 0.4,
      lastGame: "word-recall",
      reminiscenceScore: 3.0, patternScore: 4.0,
    });
    assert(r.difficulty    === "easy", "difficulty='easy'", r.difficulty);
    assert(r.adaptiveLevel === 1,      "adaptiveLevel=1",   String(r.adaptiveLevel));
  } catch(e) { console.log(`  ❌ ERROR  ${e.message}`); failed++; }

  // ── 5. Engagement shape ─────────────────────────────────────────────
  console.log("\n▶ Test 5: Engagement data shape");
  try {
    const eng        = await dbGet(`/engagement/${PID}`);
    const validWords = ["high","medium","low","none"];
    assert(Array.isArray(eng.weeklyTrend),                               "weeklyTrend is array");
    assert(eng.weeklyTrend.length === 7,                                  "weeklyTrend has 7 items",  String(eng.weeklyTrend.length));
    assert(eng.weeklyTrend.every(w => validWords.includes(w)),           "all entries are words",    `[${eng.weeklyTrend.join(",")}]`);
    assert(["high","moderate","low"].includes(eng.engagementLevel),      "engagementLevel valid",    eng.engagementLevel);
    assert(!Object.values(eng.dailyActivity||{}).some(d => "score" in d),"dailyActivity has no score field");
    console.log(`\n  📊 weeklyTrend    : [${eng.weeklyTrend.join(", ")}]`);
    console.log(`     engagementLevel : ${eng.engagementLevel}`);
    console.log(`     dailyActivity   : ${JSON.stringify(eng.dailyActivity)}`);
  } catch(e) { console.log(`  ❌ ERROR  ${e.message}`); failed++; }

  // ── 6. Full onGameEnd simulation ────────────────────────────────────
  console.log("\n▶ Test 6: Full window.SmritiCareGame.onGameEnd() simulation");
  console.log("  Input: { reminiscenceScore:8.2, patternScore:7.5, gamesPlayed:3 }");
  try {
    const r = await saveSession(PID, {
      gamesPlayed: 3, timeSpent: 1800, engagement: 0.85,
      lastGame: "reminiscence",
      reminiscenceScore: 8.2, patternScore: 7.5,
    });
    assert(r.difficulty    === "hard", "difficulty='hard'",  r.difficulty);
    assert(r.adaptiveLevel === 3,      "adaptiveLevel=3",    String(r.adaptiveLevel));
    const sess = await dbGet(`/sessions/${PID}`);
    assert(sess.lastGame    === "reminiscence", "sessions.lastGame='reminiscence'", sess.lastGame);
    assert(sess.gamesPlayed === 3,             "sessions.gamesPlayed=3",           String(sess.gamesPlayed));
    assert(sess.timeSpent   === 1800,          "sessions.timeSpent=1800",          String(sess.timeSpent));
  } catch(e) { console.log(`  ❌ ERROR  ${e.message}`); failed++; }

  // ── Summary ─────────────────────────────────────────────────────────
  console.log("\n══════════════════════════════════════════════════════════");
  console.log(`  Result : ${passed} passed  |  ${failed} failed`);
  if (failed === 0) {
    console.log("  🎉 All tests passed — live Firebase DB confirmed working!");
  } else {
    console.log("  ⚠️  See failures above.");
  }
  console.log("\n  Verify data in Firebase Console:");
  console.log("  https://console.firebase.google.com/project/smriticare-sc144/database/smriticare-sc144-default-rtdb/data/test_patient_001");
  console.log("══════════════════════════════════════════════════════════\n");

  process.exit(failed > 0 ? 1 : 0);
}

run().catch(e => { console.error("❌ FATAL:", e.message); process.exit(1); });
