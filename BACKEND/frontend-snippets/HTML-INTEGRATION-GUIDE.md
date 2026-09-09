# SmritiCare - HTML Integration Guide

## How to add Firebase to game.html and family-dashboard.html

---

## game.html — Add before </body>

```html
<!-- Firebase SDK (ES Module) -->
<script type="module">
  // 1. Copy the contents of frontend-snippets/firebase-config.js here
  //    OR import it as a module:
  //    import { SmritiCare, initGameDifficulty, onGameEnd } from './firebase-config.js';

  // 2. Replace YOUR_PROJECT_ID in firebase-config.js with your actual project ID

  // 3. On game load — fetch difficulty level:
  const PATIENT_ID = "patient_001"; // Replace with real patient ID
  const { difficulty, adaptiveLevel } = await initGameDifficulty(PATIENT_ID);
  console.log("Starting game at difficulty:", difficulty);

  // 4. When game ends — save session:
  document.addEventListener("gameEnd", async (e) => {
    await onGameEnd(PATIENT_ID, {
      gamesPlayed: e.detail.gamesPlayed,
      timeSpent: e.detail.timeSpent,        // seconds
      engagement: e.detail.engagement,      // 0.0 - 1.0
      lastGame: e.detail.lastGame,
      reminiscenceScore: e.detail.reminiscenceScore,  // 0-10
      patternScore: e.detail.patternScore,            // 0-10
    });
  });
</script>
```

---

## family-dashboard.html — Add before </body>

```html
<!-- Firebase SDK (ES Module) -->
<script type="module" src="./dashboard-firebase.js">
  // dashboard-firebase.js auto-initializes using ?patientId= URL parameter
  // Example URL: family-dashboard.html?patientId=patient_001
</script>

<!-- Required HTML elements (add these to your dashboard layout) -->
<span id="engagement-level-badge">Loading...</span>
<span id="difficulty-badge">Loading...</span>
<span id="adaptive-level">Loading...</span>
<span id="avg-score">Loading...</span>
<canvas id="weekly-chart"></canvas>
<table id="daily-activity-table"></table>
```

---

## Required: Firebase Config Values

Get these from [Firebase Console](https://console.firebase.google.com):
1. Select your SmritiCare project
2. Go to **Project Settings** → **General** → **Your apps**
3. Click **SDK setup and configuration** → **Config**
4. Replace `YOUR_API_KEY`, `YOUR_PROJECT_ID`, etc. in both snippet files

---

## API Endpoint Reference

| Method | Endpoint | Purpose |
|--------|----------|---------|
| `POST` | `/api/save-session` | Save game session + trigger adaptive engine |
| `GET` | `/api/get-progress?patientId=X` | Fetch patient difficulty/progress |
| `GET` | `/api/engagement-summary?patientId=X` | Fetch family dashboard data |

### POST /api/save-session — Request Body
```json
{
  "patientId": "patient_001",
  "date": "2026-09-09",
  "gamesPlayed": 3,
  "timeSpent": 1800,
  "engagement": 0.85,
  "lastGame": "reminiscence",
  "reminiscenceScore": 8.2,
  "patternScore": 7.5
}
```

### Adaptive Engine Logic
```
avgScore = (reminiscenceScore + patternScore) / 2
avgScore > 7   → difficulty: "hard",   adaptiveLevel: 3
avgScore 5–7   → difficulty: "medium", adaptiveLevel: 2
avgScore < 5   → difficulty: "easy",   adaptiveLevel: 1
```
