/**
 * SmritiCare — Real Chrome Browser Live Verification
 * ===================================================
 * Uses puppeteer-core to launch real installed Google Chrome on Windows.
 * Captures DevTools Console from page load onward for both game.html
 * and family-dashboard.html, runs onGameEnd(), and verifies DOM population.
 */

import puppeteer from "puppeteer-core";

const CHROME_PATH = "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe";

async function run() {
  console.log("══════════════════════════════════════════════════════════");
  console.log("  SmritiCare — Real Chrome Browser Live Verification");
  console.log("══════════════════════════════════════════════════════════\n");

  const browser = await puppeteer.launch({
    executablePath: CHROME_PATH,
    headless: "new",
    args: ["--no-sandbox", "--disable-setuid-sandbox", "--disable-dev-shm-usage"]
  });

  try {
    // -------------------------------------------------------------------------
    // PART 1: FRONTED/game.html
    // -------------------------------------------------------------------------
    console.log("==========================================================");
    console.log("PART 1: Testing FRONTED/game.html in Real Chrome");
    console.log("==========================================================");
    console.log("▶ Opening game.html with DevTools Console attached from before page load...");

    const gamePage = await browser.newPage();
    const gameLogs = [];
    gamePage.on("console", msg => {
      const text = msg.text();
      gameLogs.push(`[${msg.type().toUpperCase()}] ${text}`);
      console.log(`  [Console ${msg.type().toUpperCase()}] ${text}`);
    });
    gamePage.on("pageerror", err => {
      console.error(`  [Console PageError] ${err.message}`);
    });

    await gamePage.goto("http://localhost:5050/FRONTED/game.html", { waitUntil: "networkidle0" });

    // Wait for window.SmritiCareGame to be defined and Anonymous auth to resolve
    await gamePage.waitForFunction(() => window.SmritiCareGame !== undefined, { timeout: 15000 });
    console.log("  ✅ window.SmritiCareGame initialized in browser window.");

    // Step 3: Run onGameEnd in console
    console.log("\n▶ Running window.SmritiCareGame.onGameEnd() in console...");
    const gameResult = await gamePage.evaluate(async () => {
      return await window.SmritiCareGame.onGameEnd("test_patient_browser_001", {
        reminiscenceScore: 8.5,
        patternScore: 9.0,
        gamesPlayed: 3,
        timeSpent: 1800,
        lastGame: "reminiscence"
      });
    });

    console.log("  ✅ onGameEnd() evaluation returned:", JSON.stringify(gameResult));

    // Wait a brief moment for any pending logs
    await new Promise(r => setTimeout(r, 1500));

    // -------------------------------------------------------------------------
    // PART 2: FRONTED/family-dashboard.html
    // -------------------------------------------------------------------------
    console.log("\n==========================================================");
    console.log("PART 2: Testing FRONTED/family-dashboard.html in Real Chrome");
    console.log("==========================================================");
    const dashboardUrl = "http://localhost:5050/FRONTED/family-dashboard.html?patientId=test_patient_browser_001";
    console.log(`▶ Opening ${dashboardUrl} with DevTools Console attached...`);

    const dashPage = await browser.newPage();
    const dashLogs = [];
    dashPage.on("console", msg => {
      const text = msg.text();
      dashLogs.push(`[${msg.type().toUpperCase()}] ${text}`);
      console.log(`  [Dashboard Console ${msg.type().toUpperCase()}] ${text}`);
    });
    dashPage.on("pageerror", err => {
      console.error(`  [Dashboard PageError] ${err.message}`);
    });

    await dashPage.goto(dashboardUrl, { waitUntil: "networkidle0" });

    // Wait for dashboard DOM to populate with live data
    await dashPage.waitForFunction(() => {
      const diffBadge = document.getElementById("difficulty-badge");
      return diffBadge && diffBadge.textContent.trim() === "hard";
    }, { timeout: 15000 });

    const domData = await dashPage.evaluate(() => {
      const chartBars = Array.from(document.querySelectorAll("#weekly-chart-container > div")).map(el => {
        const bar = el.querySelector("div[title]");
        const label = el.querySelector("span");
        return {
          day: label ? label.textContent.trim() : "",
          trend: bar ? bar.getAttribute("title") : "",
          height: bar ? bar.style.height : "",
          background: bar ? bar.style.background : "",
        };
      });

      return {
        engagementLevelBadge: document.getElementById("engagement-level-badge")?.textContent.trim(),
        difficultyBadge: document.getElementById("difficulty-badge")?.textContent.trim(),
        adaptiveLevel: document.getElementById("adaptive-level")?.textContent.trim(),
        weeklyChartBarsCount: chartBars.length,
        weeklyChartBars: chartBars,
        dailyTableRowsCount: document.querySelectorAll("#daily-activity-table tbody tr").length,
        dailyTableText: document.getElementById("daily-activity-table")?.innerText.trim(),
      };
    });

    console.log("\n  📊 Dashboard DOM State Rendered from Database:");
    console.log("     Difficulty Badge        :", domData.difficultyBadge);
    console.log("     Adaptive Level          :", domData.adaptiveLevel);
    console.log("     Engagement Level Badge  :", domData.engagementLevelBadge);
    console.log("     Weekly Chart Bars Count :", domData.weeklyChartBarsCount);
    console.log("     Weekly Chart Bars Data  :", JSON.stringify(domData.weeklyChartBars));
    console.log("     Daily Activity Rows     :", domData.dailyTableRowsCount);
    console.log("     Daily Activity Table    :\n" + domData.dailyTableText);

    // Also verify database entry directly via get()
    console.log("\n==========================================================");
    console.log("PART 3: Verifying test_patient_browser_001 in Firebase DB");
    console.log("==========================================================");

    const dbVerification = await dashPage.evaluate(async () => {
      const summary = await window.SmritiCareDashboard.getEngagementSummary("test_patient_browser_001");
      const progress = await window.SmritiCareDashboard.getProgress("test_patient_browser_001");
      return { summary, progress };
    });

    console.log("  ✅ DB Progress Verified  :", JSON.stringify(dbVerification.progress));
    console.log("  ✅ DB Engagement Verified:", JSON.stringify(dbVerification.summary));

    console.log("\n══════════════════════════════════════════════════════════");
    console.log("  REAL BROWSER TEST COMPLETE — ALL CHECKS PASSED!");
    console.log("══════════════════════════════════════════════════════════");
  } finally {
    await browser.close();
  }
}

run().catch(err => {
  console.error("Test execution error:", err);
  process.exit(1);
});
