/**
 * SmritiCare Cloudflare Worker API
 * =================================
 * Serverless API hosting cognitive care game endpoints backed by
 * Firebase Realtime Database REST API and authenticated via Google OAuth2 service account.
 *
 * Endpoints:
 *   POST /api/save-session        → save game session + run adaptive engine
 *   GET  /api/get-progress        → fetch sanitized patient progress (no raw numeric scores)
 *   GET  /api/engagement-summary  → fetch family dashboard sanitized engagement
 */

import crypto from "node:crypto";
import { Buffer } from "node:buffer";

// In-memory token cache across warm invocations
let cachedToken = null;
let tokenExpiresAt = 0; // Unix timestamp in seconds

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization",
  "Content-Type": "application/json",
};

/**
 * Parses the service account secret from environment
 */
function getServiceAccount(env) {
  if (!env.FIREBASE_SERVICE_ACCOUNT) {
    throw new Error("FIREBASE_SERVICE_ACCOUNT secret is not configured in worker environment");
  }
  if (typeof env.FIREBASE_SERVICE_ACCOUNT === "object") {
    return env.FIREBASE_SERVICE_ACCOUNT;
  }
  let raw = String(env.FIREBASE_SERVICE_ACCOUNT).trim();
  if (raw.charCodeAt(0) === 0xFEFF) {
    raw = raw.slice(1);
  }
  return JSON.parse(raw);
}

/**
 * Exchanges the Google Service Account RS256 JWT for an OAuth2 Access Token.
 * Reuses active cached token if valid.
 */
async function getAccessToken(env) {
  const now = Math.floor(Date.now() / 1000);
  if (cachedToken && now < tokenExpiresAt - 300) {
    return cachedToken;
  }

  const sa = getServiceAccount(env);
  const header = { alg: "RS256", typ: "JWT" };
  const claimSet = {
    iss: sa.client_email,
    scope: "https://www.googleapis.com/auth/userinfo.email https://www.googleapis.com/auth/firebase.database",
    aud: "https://oauth2.googleapis.com/token",
    exp: now + 3600,
    iat: now,
  };

  const b64url = (str) =>
    Buffer.from(str)
      .toString("base64")
      .replace(/=/g, "")
      .replace(/\+/g, "-")
      .replace(/\//g, "_");

  const encodedHeader = b64url(JSON.stringify(header));
  const encodedClaims = b64url(JSON.stringify(claimSet));
  const unsignedToken = `${encodedHeader}.${encodedClaims}`;

  const signer = crypto.createSign("RSA-SHA256");
  signer.update(unsignedToken);
  const signature = signer
    .sign(sa.private_key, "base64")
    .replace(/=/g, "")
    .replace(/\+/g, "-")
    .replace(/\//g, "_");

  const jwt = `${unsignedToken}.${signature}`;

  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
      assertion: jwt,
    }),
  });

  if (!res.ok) {
    const errorBody = await res.text();
    throw new Error(`Google OAuth2 exchange failed [HTTP ${res.status}]: ${errorBody}`);
  }

  const data = await res.json();
  cachedToken = data.access_token;
  tokenExpiresAt = now + (data.expires_in || 3600);
  return cachedToken;
}

/**
 * Firebase Realtime Database REST helpers
 */
async function rtdbGet(env, path) {
  const token = await getAccessToken(env);
  const dbUrl = env.FIREBASE_DATABASE_URL || "https://smriticare-sc144-default-rtdb.firebaseio.com";
  const res = await fetch(`${dbUrl}/${path}.json`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!res.ok) {
    throw new Error(`Firebase RTDB GET /${path} failed [HTTP ${res.status}]: ${await res.text()}`);
  }
  return await res.json();
}

async function rtdbPut(env, path, data) {
  const token = await getAccessToken(env);
  const dbUrl = env.FIREBASE_DATABASE_URL || "https://smriticare-sc144-default-rtdb.firebaseio.com";
  const res = await fetch(`${dbUrl}/${path}.json`, {
    method: "PUT",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(data),
  });
  if (!res.ok) {
    throw new Error(`Firebase RTDB PUT /${path} failed [HTTP ${res.status}]: ${await res.text()}`);
  }
  return await res.json();
}

/**
 * Adaptive Difficulty Engine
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

function computeEngagementLevel(sessionCount, avgScore) {
  if (sessionCount >= 3 && avgScore >= 6.5) return "high";
  if (sessionCount >= 1 && avgScore >= 4) return "moderate";
  return "low";
}

function scoreToTrendWord(score) {
  if (score === 0) return "none";
  if (score > 7) return "high";
  if (score >= 5) return "medium";
  return "low";
}

function jsonResponse(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: CORS_HEADERS,
  });
}

export default {
  async fetch(request, env, ctx) {
    // Handle CORS preflight
    if (request.method === "OPTIONS") {
      return new Response(null, {
        status: 204,
        headers: CORS_HEADERS,
      });
    }

    const url = new URL(request.url);
    const pathname = url.pathname.replace(/\/+$/, "");

    try {
      // ─────────────────────────────────────────────
      // ROUTE: POST /api/save-session
      // ─────────────────────────────────────────────
      if (pathname === "/api/save-session" && request.method === "POST") {
        let body;
        try {
          body = await request.json();
        } catch {
          return jsonResponse({ error: "Invalid JSON body" }, 400);
        }

        const {
          patientId,
          date,
          gamesPlayed,
          timeSpent,
          engagement,
          lastGame,
          reminiscenceScore,
          patternScore,
        } = body;

        if (!patientId) {
          return jsonResponse({ error: "patientId is required" }, 400);
        }
        if (reminiscenceScore === undefined || patternScore === undefined) {
          return jsonResponse(
            { error: "reminiscenceScore and patternScore are required" },
            400
          );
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
        await rtdbPut(env, `sessions/${patientId}`, sessionData);

        // 2. Compute adaptive difficulty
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
        await rtdbPut(env, `progress/${patientId}`, progressData);

        // 4. Update engagement (merge with existing)
        const existing = (await rtdbGet(env, `engagement/${patientId}`)) || {
          dailyActivity: {},
          weeklyTrend: [0, 0, 0, 0, 0, 0, 0],
          engagementLevel: "low",
        };
        if (!existing.dailyActivity) existing.dailyActivity = {};

        existing.dailyActivity[sessionDate] = {
          sessions:
            (existing.dailyActivity[sessionDate]?.sessions || 0) + (gamesPlayed || 1),
          timeSpent:
            (existing.dailyActivity[sessionDate]?.timeSpent || 0) + (timeSpent || 0),
          score: adaptive.avgScore,
        };

        // Recompute 7-day weekly trend
        const today = new Date(sessionDate);
        const weeklyTrend = Array.from({ length: 7 }, (_, i) => {
          const d = new Date(today);
          d.setDate(today.getDate() - (6 - i));
          const key = d.toISOString().split("T")[0];
          return existing.dailyActivity[key]?.score || 0;
        });

        // Recompute engagement level
        const totalSessions = Object.values(existing.dailyActivity).reduce(
          (sum, day) => sum + (day.sessions || 0),
          0
        );
        const engagementLevel = computeEngagementLevel(totalSessions, adaptive.avgScore);

        const updatedEngagement = {
          dailyActivity: existing.dailyActivity,
          weeklyTrend,
          engagementLevel,
        };
        await rtdbPut(env, `engagement/${patientId}`, updatedEngagement);

        return jsonResponse({
          success: true,
          patientId,
          adaptive,
          session: sessionData,
        });
      }

      // ─────────────────────────────────────────────
      // ROUTE: GET /api/get-progress
      // ─────────────────────────────────────────────
      if (pathname === "/api/get-progress" && request.method === "GET") {
        const patientId = url.searchParams.get("patientId");
        if (!patientId) {
          return jsonResponse({ error: "patientId query parameter is required" }, 400);
        }

        const raw = await rtdbGet(env, `progress/${patientId}`);
        if (!raw) {
          return jsonResponse(
            { error: "No progress data found for this patient", patientId },
            404
          );
        }

        // Strictly strip raw numeric scores — expose only derived clinical labels
        const progress = {
          difficulty: raw.difficulty,
          adaptiveLevel: raw.adaptiveLevel,
          lastUpdated: raw.lastUpdated,
        };

        return jsonResponse({ patientId, progress });
      }

      // ─────────────────────────────────────────────
      // ROUTE: GET /api/engagement-summary
      // ─────────────────────────────────────────────
      if (pathname === "/api/engagement-summary" && request.method === "GET") {
        const patientId = url.searchParams.get("patientId");
        if (!patientId) {
          return jsonResponse({ error: "patientId query parameter is required" }, 400);
        }

        const raw = await rtdbGet(env, `engagement/${patientId}`);
        if (!raw) {
          return jsonResponse(
            { error: "No engagement data found for this patient", patientId },
            404
          );
        }

        // Strip scores from dailyActivity (sessions and timeSpent only)
        const sanitizedDailyActivity = {};
        for (const [dateKey, day] of Object.entries(raw.dailyActivity || {})) {
          sanitizedDailyActivity[dateKey] = {
            sessions: day.sessions,
            timeSpent: day.timeSpent,
          };
        }

        // Convert weeklyTrend numbers to trend words
        const sanitizedWeeklyTrend = (raw.weeklyTrend || []).map(scoreToTrendWord);

        const engagement = {
          dailyActivity: sanitizedDailyActivity,
          weeklyTrend: sanitizedWeeklyTrend,
          engagementLevel: raw.engagementLevel,
        };

        return jsonResponse({ patientId, engagement });
      }

      // ─────────────────────────────────────────────
      // Health check endpoint
      // ─────────────────────────────────────────────
      if (pathname === "/" || pathname === "/health") {
        return jsonResponse({
          status: "healthy",
          service: "SmritiCare Cloudflare Worker API",
          endpoints: [
            "POST /api/save-session",
            "GET /api/get-progress?patientId=<id>",
            "GET /api/engagement-summary?patientId=<id>",
          ],
        });
      }

      return jsonResponse({ error: `Not Found: ${pathname}` }, 404);
    } catch (error) {
      console.error("Worker error:", error);
      return jsonResponse(
        { error: "Internal server error", details: error.message },
        500
      );
    }
  },
};
