/**
 * test-cloudflare-worker.mjs
 * ===========================
 * Tests the Cloudflare Worker implementation against live Firebase Realtime Database
 * by invoking the worker's fetch handler directly with mock request/env/ctx.
 */

import { readFileSync } from "fs";
import worker from "../cloudflare-worker/src/index.js";

const SA_PATH = "C:/Users/SOUPTIK CHATTERJEE/Downloads/smriticare-sc144-79350292c258.json";

async function runTests() {
  console.log("=== SmritiCare Cloudflare Worker Verification Suite ===");

  const serviceAccountJson = readFileSync(SA_PATH, "utf8");
  const env = {
    FIREBASE_SERVICE_ACCOUNT: serviceAccountJson,
    FIREBASE_DATABASE_URL: "https://smriticare-sc144-default-rtdb.firebaseio.com",
  };
  const ctx = {};

  const testPatientId = `cf_test_patient_${Date.now()}`;
  console.log(`Using test patient ID: ${testPatientId}\n`);

  // ─────────────────────────────────────────────
  // 1. Test Health / Root
  // ─────────────────────────────────────────────
  console.log("1. Testing GET /health ...");
  const healthReq = new Request("http://localhost/health", { method: "GET" });
  const healthRes = await worker.fetch(healthReq, env, ctx);
  const healthData = await healthRes.json();
  console.log("   Status:", healthRes.status);
  console.log("   Service:", healthData.service);
  if (healthRes.status !== 200) throw new Error("Health check failed");

  // ─────────────────────────────────────────────
  // 2. Test POST /api/save-session (First Session: Scores 8.0 & 8.0 -> Hard/3)
  // ─────────────────────────────────────────────
  console.log("\n2. Testing POST /api/save-session (Adaptive High: 8.0, 8.0) ...");
  const sessionPayload = {
    patientId: testPatientId,
    date: new Date().toISOString().split("T")[0],
    gamesPlayed: 2,
    timeSpent: 1200,
    engagement: 0.88,
    lastGame: "reminiscence",
    reminiscenceScore: 8.0,
    patternScore: 8.0,
  };
  const saveReq = new Request("http://localhost/api/save-session", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(sessionPayload),
  });
  const saveRes = await worker.fetch(saveReq, env, ctx);
  const saveData = await saveRes.json();
  console.log("   Status:", saveRes.status);
  console.log("   Adaptive Result:", JSON.stringify(saveData.adaptive));
  if (saveRes.status !== 200 || !saveData.success) {
    throw new Error(`save-session failed: ${JSON.stringify(saveData)}`);
  }
  if (saveData.adaptive.difficulty !== "hard" || saveData.adaptive.adaptiveLevel !== 3) {
    throw new Error(`Expected hard/3, got ${JSON.stringify(saveData.adaptive)}`);
  }

  // ─────────────────────────────────────────────
  // 3. Test GET /api/get-progress
  // ─────────────────────────────────────────────
  console.log("\n3. Testing GET /api/get-progress ...");
  const progReq = new Request(`http://localhost/api/get-progress?patientId=${testPatientId}`, {
    method: "GET",
  });
  const progRes = await worker.fetch(progReq, env, ctx);
  const progData = await progRes.json();
  console.log("   Status:", progRes.status);
  console.log("   Progress Payload:", JSON.stringify(progData.progress));
  if (progRes.status !== 200) throw new Error("get-progress failed");
  if (progData.progress.difficulty !== "hard" || progData.progress.adaptiveLevel !== 3) {
    throw new Error(`Incorrect progress: ${JSON.stringify(progData)}`);
  }
  // Confirm raw numeric scores are absent
  if (progData.progress.reminiscenceScore !== undefined || progData.progress.avgScore !== undefined) {
    throw new Error("SECURITY VIOLATION: Raw numeric scores leaked in get-progress!");
  }

  // ─────────────────────────────────────────────
  // 4. Test GET /api/engagement-summary
  // ─────────────────────────────────────────────
  console.log("\n4. Testing GET /api/engagement-summary ...");
  const engReq = new Request(`http://localhost/api/engagement-summary?patientId=${testPatientId}`, {
    method: "GET",
  });
  const engRes = await worker.fetch(engReq, env, ctx);
  const engData = await engRes.json();
  console.log("   Status:", engRes.status);
  console.log("   Weekly Trend Words:", JSON.stringify(engData.engagement.weeklyTrend));
  console.log("   Engagement Level:", engData.engagement.engagementLevel);
  console.log("   Daily Activity:", JSON.stringify(engData.engagement.dailyActivity));
  if (engRes.status !== 200) throw new Error("engagement-summary failed");
  // Confirm trend words
  const validWords = ["high", "medium", "low", "none"];
  const allValid = engData.engagement.weeklyTrend.every((w) => validWords.includes(w));
  if (!allValid) {
    throw new Error(`Invalid trend words: ${JSON.stringify(engData.engagement.weeklyTrend)}`);
  }

  console.log("\n✅ ALL 3 WORKER ENDPOINTS VERIFIED SUCCESSFULLY AGAINST LIVE FIREBASE RTDB!");
}

runTests().catch((err) => {
  console.error("❌ Test failed:", err);
  process.exit(1);
});
