/**
 * Real Chrome Browser Verification Script via Chrome DevTools Protocol (CDP)
 * ==========================================================================
 * Launches installed Google Chrome in headless mode with remote debugging,
 * captures DevTools Console logs from page load onward for:
 * 1. game.html — verifies Anonymous auth & runs onGameEnd()
 * 2. family-dashboard.html — verifies Dashboard auth & DOM data population
 */

import { spawn } from "child_process";
import { mkdtempSync, rmSync, writeFileSync } from "fs";
import { tmpdir } from "os";
import { join } from "path";

const CHROME_PATH = "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe";
const PORT = 9222;
const tempUserDataDir = mkdtempSync(join(tmpdir(), "smriticare-chrome-"));

class CDPClient {
  constructor(wsUrl) {
    this.wsUrl = wsUrl;
    this.id = 1;
    this.callbacks = new Map();
    this.eventListeners = [];
  }

  async connect() {
    return new Promise((resolve, reject) => {
      this.ws = new WebSocket(this.wsUrl);
      this.ws.onopen = () => resolve();
      this.ws.onerror = (err) => reject(err);
      this.ws.onmessage = (event) => {
        const msg = JSON.parse(event.data);
        if (msg.id && this.callbacks.has(msg.id)) {
          const cb = this.callbacks.get(msg.id);
          this.callbacks.delete(msg.id);
          if (msg.error) cb.reject(msg.error);
          else cb.resolve(msg.result);
        } else if (msg.method) {
          for (const listener of this.eventListeners) {
            listener(msg.method, msg.params);
          }
        }
      };
    });
  }

  send(method, params = {}) {
    return new Promise((resolve, reject) => {
      const id = this.id++;
      this.callbacks.set(id, { resolve, reject });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }

  onEvent(fn) {
    this.eventListeners.push(fn);
  }

  close() {
    if (this.ws) this.ws.close();
  }
}

async function wait(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function getBrowserWsUrl() {
  for (let i = 0; i < 30; i++) {
    try {
      const res = await fetch(`http://127.0.0.1:${PORT}/json/list`);
      if (res.ok) {
        const list = await res.json();
        if (list.length > 0 && list[0].webSocketDebuggerUrl) {
          return list[0].webSocketDebuggerUrl;
        }
      }
    } catch {
      // Chrome starting up
    }
    await wait(300);
  }
  throw new Error("Failed to connect to Chrome DevTools port");
}

async function main() {
  console.log("══════════════════════════════════════════════════════════");
  console.log("  SmritiCare — Chrome Browser Live Verification");
  console.log("══════════════════════════════════════════════════════════\n");

  console.log("▶ Launching Chrome with DevTools Protocol...");
  const chromeProc = spawn(
    CHROME_PATH,
    [
      `--remote-debugging-port=${PORT}`,
      "--headless=new",
      "--disable-gpu",
      "--no-first-run",
      "--no-default-browser-check",
      `--user-data-dir=${tempUserDataDir}`,
      "about:blank",
    ],
    { stdio: "ignore" }
  );

  try {
    const wsUrl = await getBrowserWsUrl();
    console.log("  ✅ Chrome DevTools connected:", wsUrl);

    const cdp = new CDPClient(wsUrl);
    await cdp.connect();

    // Enable domains before navigation
    await cdp.send("Page.enable");
    await cdp.send("Runtime.enable");
    await cdp.send("Console.enable");

    // =========================================================================
    // PART 1: FRONTED/game.html
    // =========================================================================
    console.log("\n==========================================================");
    console.log("PART 1: Testing FRONTED/game.html");
    console.log("==========================================================");

    const gameLogs = [];
    const gameListener = (method, params) => {
      if (method === "Runtime.consoleAPICalled") {
        const text = params.args.map((a) => a.value || a.description || "").join(" ");
        gameLogs.push(`[${params.type.toUpperCase()}] ${text}`);
        console.log(`  [Console] ${text}`);
      } else if (method === "Runtime.exceptionThrown") {
        const text = params.exceptionDetails.text + " " + (params.exceptionDetails.exception?.description || "");
        gameLogs.push(`[EXCEPTION] ${text}`);
        console.log(`  [Exception] ${text}`);
      }
    };
    cdp.onEvent(gameListener);

    console.log("▶ Navigating to http://localhost:5050/FRONTED/game.html...");
    await cdp.send("Page.navigate", { url: "http://localhost:5050/FRONTED/game.html" });

    // Wait for anonymous auth log or 5 seconds
    console.log("▶ Waiting for page load and Anonymous Auth initialization...");
    let authFound = false;
    for (let i = 0; i < 30; i++) {
      if (gameLogs.some((l) => l.includes("Anonymous auth active"))) {
        authFound = true;
        break;
      }
      await wait(300);
    }

    if (authFound) {
      console.log("  ✅ Anonymous auth confirmed in browser console!");
    } else {
      console.log("  ⚠️ Timed out waiting for auth log. Checking captured logs...");
    }

    // Step 3: Run onGameEnd() in game.html
    console.log("\n▶ Running window.SmritiCareGame.onGameEnd() in browser console...");
    const evalResult = await cdp.send("Runtime.evaluate", {
      expression: `
        window.SmritiCareGame.onGameEnd("test_patient_browser_001", {
          reminiscenceScore: 8.5,
          patternScore: 9.0,
          gamesPlayed: 3,
          timeSpent: 1800,
          lastGame: "reminiscence"
        })
      `,
      awaitPromise: true,
      returnByValue: true,
    });

    console.log("  ✅ onGameEnd() evaluation returned:", JSON.stringify(evalResult.result?.value));
    await wait(2000); // Allow logs and DB write to flush

    // =========================================================================
    // PART 2: FRONTED/family-dashboard.html
    // =========================================================================
    console.log("\n==========================================================");
    console.log("PART 2: Testing FRONTED/family-dashboard.html");
    console.log("==========================================================");

    const dashboardLogs = [];
    const dashboardListener = (method, params) => {
      if (method === "Runtime.consoleAPICalled") {
        const text = params.args.map((a) => a.value || a.description || "").join(" ");
        dashboardLogs.push(`[${params.type.toUpperCase()}] ${text}`);
        console.log(`  [Dashboard Console] ${text}`);
      } else if (method === "Runtime.exceptionThrown") {
        const text = params.exceptionDetails.text + " " + (params.exceptionDetails.exception?.description || "");
        dashboardLogs.push(`[EXCEPTION] ${text}`);
        console.log(`  [Dashboard Exception] ${text}`);
      }
    };
    cdp.onEvent(dashboardListener);

    const dashboardUrl = "http://localhost:5050/FRONTED/family-dashboard.html?patientId=test_patient_browser_001";
    console.log(`▶ Navigating to ${dashboardUrl}...`);
    await cdp.send("Page.navigate", { url: dashboardUrl });

    // Wait for dashboard initialization and data rendering
    console.log("▶ Waiting for dashboard authentication & real-time data render...");
    await wait(4000);

    // Read DOM values from family-dashboard.html
    console.log("\n▶ Inspecting rendered DOM elements in family-dashboard.html...");
    const domInspection = await cdp.send("Runtime.evaluate", {
      expression: `
        ({
          difficultyBadge: document.getElementById("difficulty-badge") ? document.getElementById("difficulty-badge").textContent.trim() : null,
          adaptiveLevel: document.getElementById("adaptive-level") ? document.getElementById("adaptive-level").textContent.trim() : null,
          engagementLevelBadge: document.getElementById("engagement-level-badge") ? document.getElementById("engagement-level-badge").textContent.trim() : null,
          chartBarsCount: document.querySelectorAll("#weekly-chart-container > div").length,
          chartHTML: document.getElementById("weekly-chart-container") ? document.getElementById("weekly-chart-container").innerHTML.trim() : null,
          tableRowsCount: document.querySelectorAll("#daily-activity-table tbody tr").length,
          tableHTML: document.getElementById("daily-activity-table") ? document.getElementById("daily-activity-table").innerHTML.trim() : null,
        })
      `,
      returnByValue: true,
    });

    const dom = domInspection.result?.value || {};
    console.log("\n  📊 DOM Elements Populated From Database:");
    console.log("     #difficulty-badge       :", dom.difficultyBadge);
    console.log("     #adaptive-level         :", dom.adaptiveLevel);
    console.log("     #engagement-level-badge :", dom.engagementLevelBadge);
    console.log("     Weekly chart bar count  :", dom.chartBarsCount);
    console.log("     Daily table row count   :", dom.tableRowsCount);

    // Capture screenshot of rendered dashboard
    const screenshot = await cdp.send("Page.captureScreenshot", { format: "png" });
    const screenshotPath = "d:\\SmritiCare\\BACKEND\\tests\\dashboard-screenshot.png";
    writeFileSync(screenshotPath, Buffer.from(screenshot.data, "base64"));
    console.log("\n  📷 Dashboard screenshot captured to:", screenshotPath);

    cdp.close();
  } finally {
    chromeProc.kill();
    try {
      rmSync(tempUserDataDir, { recursive: true, force: true });
    } catch {}
  }
}

main().catch(console.error);
