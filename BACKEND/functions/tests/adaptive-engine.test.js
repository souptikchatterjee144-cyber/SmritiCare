/**
 * SmritiCare - Unit Tests for Adaptive Difficulty Engine
 * Run: npm test (from functions/ directory)
 */

// ─── Inline the adaptive engine for unit testing ───────────────────────────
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

// ─── Tests ──────────────────────────────────────────────────────────────────
describe("Adaptive Difficulty Engine", () => {
  describe("computeAdaptiveDifficulty()", () => {
    test("avgScore > 7 → difficulty: hard, adaptiveLevel: 3", () => {
      const result = computeAdaptiveDifficulty(8, 7.5);
      expect(result.difficulty).toBe("hard");
      expect(result.adaptiveLevel).toBe(3);
      expect(result.avgScore).toBe(7.75);
    });

    test("avgScore exactly 7.1 → difficulty: hard", () => {
      const result = computeAdaptiveDifficulty(7.2, 7.0);
      expect(result.difficulty).toBe("hard");
      expect(result.adaptiveLevel).toBe(3);
    });

    test("avgScore exactly 7 → difficulty: medium, adaptiveLevel: 2", () => {
      const result = computeAdaptiveDifficulty(7, 7);
      expect(result.difficulty).toBe("medium");
      expect(result.adaptiveLevel).toBe(2);
      expect(result.avgScore).toBe(7.0);
    });

    test("avgScore 5–7 → difficulty: medium, adaptiveLevel: 2", () => {
      const result = computeAdaptiveDifficulty(6, 5.5);
      expect(result.difficulty).toBe("medium");
      expect(result.adaptiveLevel).toBe(2);
      expect(result.avgScore).toBe(5.75);
    });

    test("avgScore exactly 5 → difficulty: medium", () => {
      const result = computeAdaptiveDifficulty(5, 5);
      expect(result.difficulty).toBe("medium");
      expect(result.adaptiveLevel).toBe(2);
    });

    test("avgScore < 5 → difficulty: easy, adaptiveLevel: 1", () => {
      const result = computeAdaptiveDifficulty(3, 4);
      expect(result.difficulty).toBe("easy");
      expect(result.adaptiveLevel).toBe(1);
      expect(result.avgScore).toBe(3.5);
    });

    test("avgScore 0 → difficulty: easy", () => {
      const result = computeAdaptiveDifficulty(0, 0);
      expect(result.difficulty).toBe("easy");
      expect(result.adaptiveLevel).toBe(1);
      expect(result.avgScore).toBe(0);
    });

    test("avgScore 10 → difficulty: hard", () => {
      const result = computeAdaptiveDifficulty(10, 10);
      expect(result.difficulty).toBe("hard");
      expect(result.adaptiveLevel).toBe(3);
    });
  });

  describe("computeEngagementLevel()", () => {
    test("3+ sessions and avgScore >= 6.5 → high", () => {
      expect(computeEngagementLevel(3, 7.5)).toBe("high");
    });

    test("1 session and avgScore >= 4 → moderate", () => {
      expect(computeEngagementLevel(1, 5.0)).toBe("moderate");
    });

    test("0 sessions → low", () => {
      expect(computeEngagementLevel(0, 8)).toBe("low");
    });

    test("3 sessions but low avgScore → moderate (not high)", () => {
      expect(computeEngagementLevel(3, 4.0)).toBe("moderate");
    });
  });
});
