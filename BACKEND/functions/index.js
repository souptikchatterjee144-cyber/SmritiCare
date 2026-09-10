/**
 * SmritiCare - Firebase Cloud Functions
 * ======================================
 * Adaptive Engine + REST API for cognitive care game sessions.
 *
 * Endpoints:
 *   POST /api/save-session        → save game session + run adaptive engine
 *   GET  /api/get-progress        → fetch patient progress
 *   GET  /api/engagement-summary  → fetch family dashboard engagement data
 */

"use strict";

const functions = require("firebase-functions");
const admin = require("firebase-admin");
const express = require("express");
const cors = require("cors");

// ─────────────────────────────────────────────
// Initialize Firebase Admin SDK
// ─────────────────────────────────────────────
admin.initializeApp();
const db = admin.database();

// ─────────────────────────────────────────────
// Express App Setup
// ─────────────────────────────────────────────
const app = express();
app.use(cors({ origin: true }));
app.use(express.json());

// ─────────────────────────────────────────────
// ADAPTIVE DIFFICULTY ENGINE
// ─────────────────────────────────────────────
/**
 * Computes the adaptive difficulty level for a patient
 * based on their latest reminiscence and pattern scores.
 *
 * Rules:
 *   avgScore > 7      → difficulty: "hard",   adaptiveLevel: 3
 *   avgScore 5–7      → difficulty: "medium",  adaptiveLevel: 2
 *   avgScore < 5      → difficulty: "easy",    adaptiveLevel: 1
 *
 * @param {number} reminiscenceScore - Score from memory/reminiscence game (0–10)
 * @param {number} patternScore      - Score from pattern recognition game (0–10)
 * @returns {{ difficulty: string, adaptiveLevel: number, avgScore: number }}
 */
function computeAdaptiveDifficulty(reminiscenceScore, patternScore) {
  const avg = (reminiscenceScore + patternScore) / 2;
  let difficulty;
  let adaptiveLevel;

  if (avg > 7) {
    difficulty = "hard";
    adaptiveLevel = 3;
  } else if (avg >= 5) {
    difficulty = "medium";
    adaptiveLevel = 2;
  } else {
    difficulty = "easy";
    adaptiveLevel = 1;
  }

  return { difficulty, adaptiveLevel, avgScore: parseFloat(avg.toFixed(2)) };
}

/**
 * Computes engagement level based on number of sessions and average score.
 *
 * @param {number} sessionCount
 * @param {number} avgScore
 * @returns {string} "high" | "moderate" | "low"
 */
function computeEngagementLevel(sessionCount, avgScore) {
  if (sessionCount >= 3 && avgScore >= 6.5) return "high";
  if (sessionCount >= 1 && avgScore >= 4) return "moderate";
  return "low";
}

/**
 * Converts a raw numeric score (0–10) to a trend word.
 * Used to sanitize weeklyTrend before returning it to clients.
 *
 * @param {number} score
 * @returns {string} "high" | "medium" | "low" | "none"
 */
function scoreToTrendWord(score) {
  if (score === 0) return "none";   // no activity that day
  if (score > 7)   return "high";
  if (score >= 5)  return "medium";
  return "low";
}

// ─────────────────────────────────────────────
// ROUTE: POST /api/save-session
// ─────────────────────────────────────────────
/**
 * Saves a game session and updates patient progress + engagement.
 *
 * Request body:
 * {
 *   "patientId": "patient_001",
 *   "date": "2026-09-09",               // ISO date string
 *   "gamesPlayed": 3,
 *   "timeSpent": 1800,                  // seconds
 *   "engagement": 0.85,                 // 0.0 – 1.0
 *   "lastGame": "reminiscence",
 *   "reminiscenceScore": 8.2,           // 0–10
 *   "patternScore": 7.5                 // 0–10
 * }
 *
 * Response:
 * {
 *   "success": true,
 *   "patientId": "patient_001",
 *   "adaptive": { "difficulty": "hard", "adaptiveLevel": 3, "avgScore": 7.85 }
 * }
 */
app.post("/api/save-session", async (req, res) => {
  try {
    const {
      patientId,
      date,
      gamesPlayed,
      timeSpent,
      engagement,
      lastGame,
      reminiscenceScore,
      patternScore,
    } = req.body;

    // Validate required fields
    if (!patientId) {
      return res.status(400).json({ error: "patientId is required" });
    }
    if (reminiscenceScore === undefined || patternScore === undefined) {
      return res.status(400).json({
        error: "reminiscenceScore and patternScore are required",
      });
    }

    const sessionDate = date || new Date().toISOString().split("T")[0];
    const timestamp = new Date().toISOString();

    // 1. Save session data
    const sessionData = {
      date: sessionDate,
      gamesPlayed: gamesPlayed || 1,
      timeSpent: timeSpent || 0,
      engagement: engagement || 0,
      lastGame: lastGame || "unknown",
      timestamp,
    };
    await db.ref(`sessions/${patientId}`).set(sessionData);

    // 2. Run adaptive engine
    const adaptive = computeAdaptiveDifficulty(reminiscenceScore, patternScore);

    // 3. Update progress
    const progressData = {
      reminiscenceScore,
      patternScore,
      difficulty: adaptive.difficulty,
      adaptiveLevel: adaptive.adaptiveLevel,
      avgScore: adaptive.avgScore,
      lastUpdated: timestamp,
    };
    await db.ref(`progress/${patientId}`).set(progressData);

    // 4. Update engagement — fetch existing to merge daily activity
    const engagementRef = db.ref(`engagement/${patientId}`);
    const snapshot = await engagementRef.once("value");
    const existing = snapshot.val() || {
      dailyActivity: {},
      weeklyTrend: [0, 0, 0, 0, 0, 0, 0],
      engagementLevel: "low",
    };

    // Update today's daily activity
    existing.dailyActivity[sessionDate] = {
      sessions: (existing.dailyActivity[sessionDate]?.sessions || 0) + (gamesPlayed || 1),
      timeSpent: (existing.dailyActivity[sessionDate]?.timeSpent || 0) + (timeSpent || 0),
      score: adaptive.avgScore,
    };

    // Recompute weekly trend (last 7 days)
    const today = new Date(sessionDate);
    const weeklyTrend = Array.from({ length: 7 }, (_, i) => {
      const d = new Date(today);
      d.setDate(today.getDate() - (6 - i));
      const key = d.toISOString().split("T")[0];
      return existing.dailyActivity[key]?.score || 0;
    });

    // Recompute engagement level
    const totalSessions = Object.values(existing.dailyActivity).reduce(
      (sum, day) => sum + day.sessions,
      0
    );
    const engagementLevel = computeEngagementLevel(totalSessions, adaptive.avgScore);

    const updatedEngagement = {
      dailyActivity: existing.dailyActivity,
      weeklyTrend,
      engagementLevel,
    };
    await engagementRef.set(updatedEngagement);

    return res.status(200).json({
      success: true,
      patientId,
      adaptive,
      session: sessionData,
    });
  } catch (error) {
    console.error("save-session error:", error);
    return res.status(500).json({ error: "Internal server error", details: error.message });
  }
});

// ─────────────────────────────────────────────
// ROUTE: GET /api/get-progress
// ─────────────────────────────────────────────
/**
 * Fetches the current adaptive progress for a patient.
 * Raw numeric scores are NEVER returned — only derived labels.
 *
 * Query params:
 *   ?patientId=patient_001
 *
 * Response:
 * {
 *   "patientId": "patient_001",
 *   "progress": {
 *     "difficulty": "hard",
 *     "adaptiveLevel": 3,
 *     "lastUpdated": "2026-09-09T17:00:00Z"
 *   }
 * }
 */
app.get("/api/get-progress", async (req, res) => {
  try {
    const { patientId } = req.query;

    if (!patientId) {
      return res.status(400).json({ error: "patientId query parameter is required" });
    }

    const snapshot = await db.ref(`progress/${patientId}`).once("value");
    const raw = snapshot.val();

    if (!raw) {
      return res.status(404).json({
        error: "No progress data found for this patient",
        patientId,
      });
    }

    // Strip all raw numeric scores — only expose derived labels
    const progress = {
      difficulty:   raw.difficulty,
      adaptiveLevel: raw.adaptiveLevel,
      lastUpdated:  raw.lastUpdated,
    };

    return res.status(200).json({ patientId, progress });
  } catch (error) {
    console.error("get-progress error:", error);
    return res.status(500).json({ error: "Internal server error", details: error.message });
  }
});

// ─────────────────────────────────────────────
// ROUTE: GET /api/engagement-summary
// ─────────────────────────────────────────────
/**
 * Fetches the family dashboard engagement summary for a patient.
 * Raw numeric scores are NEVER returned — weeklyTrend is words,
 * dailyActivity contains only sessions count and timeSpent.
 *
 * Query params:
 *   ?patientId=patient_001
 *
 * Response:
 * {
 *   "patientId": "patient_001",
 *   "engagement": {
 *     "dailyActivity": {
 *       "2026-09-09": { "sessions": 3, "timeSpent": 1800 }
 *     },
 *     "weeklyTrend": ["medium", "medium", "high", "high", "none", "none", "none"],
 *     "engagementLevel": "high"
 *   }
 * }
 */
app.get("/api/engagement-summary", async (req, res) => {
  try {
    const { patientId } = req.query;

    if (!patientId) {
      return res.status(400).json({ error: "patientId query parameter is required" });
    }

    const snapshot = await db.ref(`engagement/${patientId}`).once("value");
    const raw = snapshot.val();

    if (!raw) {
      return res.status(404).json({
        error: "No engagement data found for this patient",
        patientId,
      });
    }

    // Strip raw scores from dailyActivity — sessions + timeSpent only
    const sanitizedDailyActivity = {};
    for (const [date, day] of Object.entries(raw.dailyActivity || {})) {
      sanitizedDailyActivity[date] = {
        sessions:  day.sessions,
        timeSpent: day.timeSpent,
      };
    }

    // Convert weeklyTrend numbers → words
    const sanitizedWeeklyTrend = (raw.weeklyTrend || []).map(scoreToTrendWord);

    const engagement = {
      dailyActivity: sanitizedDailyActivity,
      weeklyTrend:   sanitizedWeeklyTrend,
      engagementLevel: raw.engagementLevel,
    };

    return res.status(200).json({ patientId, engagement });
  } catch (error) {
    console.error("engagement-summary error:", error);
    return res.status(500).json({ error: "Internal server error", details: error.message });
  }
});

// ─────────────────────────────────────────────
// ROUTE: POST /api/add-family-member
// ─────────────────────────────────────────────
/**
 * Adds a new family member UID to a patient's authorized viewers (patientOwners).
 * Protected: ONLY an EXISTING owner or the patient creator can authorize new members.
 * Authentication: Strictly requires a valid Firebase ID token via Authorization: Bearer <token>.
 *
 * Headers:
 *   Authorization: Bearer <Firebase_ID_Token>
 *
 * Request body:
 * {
 *   "patientId": "patient_001",
 *   "newMemberUid": "family_member_uid_xyz"
 * }
 */
app.post("/api/add-family-member", async (req, res) => {
  try {
    const { patientId, newMemberUid } = req.body;

    if (!patientId || !newMemberUid) {
      return res.status(400).json({ error: "patientId and newMemberUid are required" });
    }

    // 1. Enforce Firebase Auth ID token strictly from Authorization header
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith("Bearer ")) {
      return res.status(401).json({
        error: "Unauthorized: Missing or malformed Authorization header. Expected 'Bearer <ID_TOKEN>'.",
      });
    }

    const idToken = authHeader.split("Bearer ")[1].trim();
    let callerUid;
    try {
      const decoded = await admin.auth().verifyIdToken(idToken);
      callerUid = decoded.uid;
    } catch (authError) {
      return res.status(401).json({
        error: "Unauthorized: Invalid or expired Firebase ID token.",
        details: authError.message,
      });
    }

    // 2. Verify caller is ALREADY an owner of this patientId
    const ownerSnap = await db.ref(`patientOwners/${patientId}`).once("value");
    const owners = ownerSnap.val();

    const isOwner =
      callerUid === patientId ||
      (owners && (owners[callerUid] === true || owners === callerUid));

    if (!isOwner) {
      return res.status(403).json({
        error: "Forbidden: Caller is not an existing owner of this patient.",
        patientId,
      });
    }

    // 3. Deliberately grant read/write access via Firebase Admin SDK
    await db.ref(`patientOwners/${patientId}/${newMemberUid}`).set(true);

    return res.status(200).json({
      success: true,
      message: `UID ${newMemberUid} successfully added as authorized family viewer for ${patientId}`,
      patientId,
      newMemberUid,
      authorizedBy: callerUid,
    });
  } catch (error) {
    console.error("add-family-member error:", error);
    return res.status(500).json({ error: "Internal server error", details: error.message });
  }
});

// ─────────────────────────────────────────────
// Export as Firebase Cloud Function
// ─────────────────────────────────────────────
exports.api = functions.https.onRequest(app);

