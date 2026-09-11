/**
 * test-live-worker.mjs
 * =====================
 * Tests the live deployed Cloudflare Worker at https://smriticare-api.smriticare-sc144.workers.dev
 * Verifies all 3 core endpoints against live Firebase Realtime Database.
 */

const BASE_URL = "https://smriticare-api.smriticare-sc144.workers.dev";
const testPatientId = `live_worker_patient_${Date.now()}`;

async function runLiveTests() {
  console.log("========================================================");
  console.log("Testing Live Cloudflare Worker:", BASE_URL);
  console.log("Test Patient ID:", testPatientId);
  console.log("========================================================\n");

  // 1. Health check
  console.log("1. Checking GET /health ...");
  const healthRes = await fetch(`${BASE_URL}/health`);
  const healthData = await healthRes.json();
  console.log("   Status:", healthRes.status);
  console.log("   Body:", JSON.stringify(healthData));
  if (healthRes.status !== 200) throw new Error("Health check failed");

  // 2. Save Session (POST /api/save-session)
  console.log("\n2. Checking POST /api/save-session ...");
  const sessionPayload = {
    patientId: testPatientId,
    date: new Date().toISOString().split("T")[0],
    gamesPlayed: 3,
    timeSpent: 1500,
    engagement: 0.92,
    lastGame: "pattern",
    reminiscenceScore: 8.5,
    patternScore: 7.5,
  };
  const saveRes = await fetch(`${BASE_URL}/api/save-session`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(sessionPayload),
  });
  const saveData = await saveRes.json();
  console.log("   Status:", saveRes.status);
  console.log("   Adaptive Result:", JSON.stringify(saveData.adaptive));
  console.log("   Session Result:", JSON.stringify(saveData.session));
  if (saveRes.status !== 200 || !saveData.success) {
    throw new Error(`save-session failed: ${JSON.stringify(saveData)}`);
  }
  if (saveData.adaptive.difficulty !== "hard" || saveData.adaptive.adaptiveLevel !== 3) {
    throw new Error(`Adaptive engine mismatch: ${JSON.stringify(saveData.adaptive)}`);
  }

  // 3. Get Progress (GET /api/get-progress)
  console.log("\n3. Checking GET /api/get-progress ...");
  const progRes = await fetch(`${BASE_URL}/api/get-progress?patientId=${testPatientId}`);
  const progData = await progRes.json();
  console.log("   Status:", progRes.status);
  console.log("   Progress Payload:", JSON.stringify(progData.progress));
  if (progRes.status !== 200) throw new Error("get-progress failed");
  if (progData.progress.difficulty !== "hard" || progData.progress.adaptiveLevel !== 3) {
    throw new Error(`Progress mismatch: ${JSON.stringify(progData)}`);
  }
  // Confirm raw numeric scores are stripped
  if (progData.progress.reminiscenceScore !== undefined || progData.progress.avgScore !== undefined) {
    throw new Error("SECURITY VIOLATION: Raw numeric scores leaked in get-progress!");
  }

  // 4. Get Engagement Summary (GET /api/engagement-summary)
  console.log("\n4. Checking GET /api/engagement-summary ...");
  const engRes = await fetch(`${BASE_URL}/api/engagement-summary?patientId=${testPatientId}`);
  const engData = await engRes.json();
  console.log("   Status:", engRes.status);
  console.log("   Weekly Trend:", JSON.stringify(engData.engagement.weeklyTrend));
  console.log("   Engagement Level:", engData.engagement.engagementLevel);
  console.log("   Daily Activity:", JSON.stringify(engData.engagement.dailyActivity));
  if (engRes.status !== 200) throw new Error("engagement-summary failed");

  console.log("\n========================================================");
  console.log("🎉 ALL 3 LIVE CLOUDFLARE WORKER ENDPOINTS VERIFIED SUCCESSFULLY!");
  console.log("========================================================");
}

runLiveTests().catch((err) => {
  console.error("❌ Live test failed:", err);
  process.exit(1);
});
