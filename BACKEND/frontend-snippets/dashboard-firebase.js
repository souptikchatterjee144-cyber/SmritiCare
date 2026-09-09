/**
 * SmritiCare - Firebase Integration for family-dashboard.html
 * =============================================================
 * Add this script to family-dashboard.html before the closing </body> tag.
 * Replace YOUR_FIREBASE_CONFIG with values from Firebase Console:
 *   Project Settings → General → Your apps → SDK setup and configuration
 *
 * Usage:
 *   SmritiCareDashboard.getEngagementSummary("patient_001")
 *   SmritiCareDashboard.listenToProgress("patient_001", callback)
 */

import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.0/firebase-app.js";
import {
  getDatabase,
  ref,
  onValue,
  off,
} from "https://www.gstatic.com/firebasejs/10.12.0/firebase-database.js";

// ─── 1. Firebase Config ──────────────────────────────────────────────────────
// Replace with your actual Firebase project config from Firebase Console
const FIREBASE_CONFIG = {
  apiKey: "YOUR_API_KEY",
  authDomain: "YOUR_PROJECT_ID.firebaseapp.com",
  databaseURL: "https://YOUR_PROJECT_ID-default-rtdb.firebaseio.com",
  projectId: "YOUR_PROJECT_ID",
  storageBucket: "YOUR_PROJECT_ID.appspot.com",
  messagingSenderId: "YOUR_SENDER_ID",
  appId: "YOUR_APP_ID",
};

// ─── 2. Cloud Functions Base URL ─────────────────────────────────────────────
const FUNCTIONS_BASE_URL = "https://us-central1-YOUR_PROJECT_ID.cloudfunctions.net";

// ─── 3. Initialize Firebase ──────────────────────────────────────────────────
const firebaseApp = initializeApp(FIREBASE_CONFIG);
const database = getDatabase(firebaseApp);

// ─── 4. SmritiCare Dashboard API Helper ──────────────────────────────────────
const SmritiCareDashboard = (() => {
  /**
   * Fetch engagement summary for the family dashboard.
   *
   * @param {string} patientId - Unique patient identifier
   * @returns {Promise<{ patientId: string, engagement: Object }>}
   *
   * @example
   * const data = await SmritiCareDashboard.getEngagementSummary("patient_001");
   * const { dailyActivity, weeklyTrend, engagementLevel } = data.engagement;
   *
   * // Render weekly chart:
   * renderWeeklyChart(weeklyTrend);
   *
   * // Show engagement badge:
   * document.getElementById("engagement-badge").textContent = engagementLevel; // "high" | "moderate" | "low"
   */
  async function getEngagementSummary(patientId) {
    const response = await fetch(
      `${FUNCTIONS_BASE_URL}/api/api/engagement-summary?patientId=${encodeURIComponent(patientId)}`
    );

    if (!response.ok) {
      const err = await response.json();
      throw new Error(`Get engagement failed: ${err.error}`);
    }

    return response.json();
  }

  /**
   * Subscribe to real-time progress updates for a patient.
   * Uses Firebase Realtime Database onValue listener.
   *
   * @param {string} patientId - Unique patient identifier
   * @param {function} callback - Called with progress data whenever it changes
   * @returns {function} unsubscribe - Call to stop listening
   *
   * @example
   * const unsubscribe = SmritiCareDashboard.listenToProgress("patient_001", (progress) => {
   *   document.getElementById("difficulty-badge").textContent = progress.difficulty;
   *   document.getElementById("adaptive-level").textContent = `Level ${progress.adaptiveLevel}`;
   *   document.getElementById("avg-score").textContent = `${progress.avgScore}/10`;
   * });
   *
   * // When leaving the page:
   * unsubscribe();
   */
  function listenToProgress(patientId, callback) {
    const progressRef = ref(database, `progress/${patientId}`);

    onValue(progressRef, (snapshot) => {
      const data = snapshot.val();
      if (data) {
        callback(data);
      }
    });

    // Return unsubscribe function
    return () => off(progressRef);
  }

  /**
   * Subscribe to real-time engagement updates.
   *
   * @param {string} patientId - Unique patient identifier
   * @param {function} callback - Called with engagement data whenever it changes
   * @returns {function} unsubscribe - Call to stop listening
   *
   * @example
   * const unsubscribe = SmritiCareDashboard.listenToEngagement("patient_001", (engagement) => {
   *   updateWeeklyChart(engagement.weeklyTrend);
   *   updateDailyTable(engagement.dailyActivity);
   * });
   */
  function listenToEngagement(patientId, callback) {
    const engagementRef = ref(database, `engagement/${patientId}`);

    onValue(engagementRef, (snapshot) => {
      const data = snapshot.val();
      if (data) {
        callback(data);
      }
    });

    return () => off(engagementRef);
  }

  return { getEngagementSummary, listenToProgress, listenToEngagement };
})();

// ─── 5. Example: Initialize family dashboard ─────────────────────────────────
/**
 * Call this when family-dashboard.html loads.
 * Renders engagement data and subscribes to real-time updates.
 */
async function initFamilyDashboard(patientId) {
  try {
    // Fetch initial engagement summary (REST)
    const data = await SmritiCareDashboard.getEngagementSummary(patientId);
    const { dailyActivity, weeklyTrend, engagementLevel } = data.engagement;

    // ── Render engagement level badge ──
    const badge = document.getElementById("engagement-level-badge");
    if (badge) {
      badge.textContent = engagementLevel.toUpperCase();
      badge.className = `badge badge-${engagementLevel}`; // Apply CSS class
    }

    // ── Render weekly trend ──
    // weeklyTrend = [score_6daysAgo, ..., score_today]
    // Pass to your charting library (Chart.js, D3, etc.)
    const chartEl = document.getElementById("weekly-chart");
    if (chartEl && window.renderWeeklyChart) {
      window.renderWeeklyChart(chartEl, weeklyTrend);
    }

    // ── Render daily activity table ──
    const tableEl = document.getElementById("daily-activity-table");
    if (tableEl) {
      const rows = Object.entries(dailyActivity)
        .sort(([a], [b]) => b.localeCompare(a)) // Newest first
        .map(([date, activity]) => `
          <tr>
            <td>${date}</td>
            <td>${activity.sessions}</td>
            <td>${Math.round(activity.timeSpent / 60)} min</td>
            <td>${activity.score}/10</td>
          </tr>
        `)
        .join("");
      tableEl.innerHTML = `
        <thead><tr><th>Date</th><th>Sessions</th><th>Time</th><th>Score</th></tr></thead>
        <tbody>${rows}</tbody>
      `;
    }

    // ── Subscribe to real-time progress updates ──
    SmritiCareDashboard.listenToProgress(patientId, (progress) => {
      const diffEl = document.getElementById("difficulty-badge");
      if (diffEl) diffEl.textContent = progress.difficulty;

      const levelEl = document.getElementById("adaptive-level");
      if (levelEl) levelEl.textContent = `Level ${progress.adaptiveLevel}`;

      const scoreEl = document.getElementById("avg-score");
      if (scoreEl) scoreEl.textContent = `${progress.avgScore}/10`;
    });

    // ── Subscribe to real-time engagement updates ──
    SmritiCareDashboard.listenToEngagement(patientId, (engagement) => {
      console.log("SmritiCare: Real-time engagement update:", engagement.engagementLevel);
      // Re-render chart with updated data
    });

    console.log("SmritiCare: Family dashboard initialized for patient:", patientId);
  } catch (error) {
    console.error("SmritiCare: Dashboard init failed:", error.message);
  }
}

// ─── Auto-init if patientId is in URL params ──────────────────────────────────
// e.g., family-dashboard.html?patientId=patient_001
const urlParams = new URLSearchParams(window.location.search);
const patientId = urlParams.get("patientId") || "patient_001"; // Default fallback
initFamilyDashboard(patientId);

export { SmritiCareDashboard, initFamilyDashboard };
