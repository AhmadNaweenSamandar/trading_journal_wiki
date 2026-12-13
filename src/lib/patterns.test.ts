import { describe, expect, it } from "vitest";

import {
  dayPatterns,
  detectDrift,
  findCascades,
  maxDrawdown,
  planAdherence,
  ruleViolations,
} from "./patterns";
import { DEFAULT_SETTINGS } from "./taxonomy";
import { trade } from "../test/trade";

describe("findCascades", () => {
  it("links a re-entry inside the window and stops once the gap is too wide", () => {
    const loss = trade({
      id: "loss",
      seq: 1,
      entryAt: "2026-01-02T09:00",
      exitAt: "2026-01-02T10:00",
      exitPrice: 90,
      outcome: "loss",
    });
    const follow = trade({
      id: "follow",
      seq: 2,
      entryAt: "2026-01-02T10:20",
      exitAt: "2026-01-02T10:40",
      exitPrice: 120,
    });
    const later = trade({
      id: "later",
      seq: 3,
      entryAt: "2026-01-02T12:00",
      exitAt: "2026-01-02T12:20",
    });

    const cascades = findCascades([later, loss, follow], 60);
    expect(cascades).toHaveLength(1);
    expect(cascades[0].trigger.id).toBe("loss");
    expect(cascades[0].followUps.map((item) => item.id)).toEqual(["follow"]);
  });
});

describe("planAdherence", () => {
  it("prices off-plan results separately and flags the share against the threshold", () => {
    const trades = [
      trade({ id: "1", rulesFollowed: true, exitPrice: 120 }),
      trade({ id: "2", rulesFollowed: true, exitPrice: 80, outcome: "loss" }),
      trade({ id: "3", rulesFollowed: false, exitPrice: 130 }),
    ];
    const tight = planAdherence(trades, 30);
    expect(tight.offPlanCount).toBe(1);
    expect(tight.offPlanShare).toBeCloseTo(100 / 3);
    expect(tight.breachesThreshold).toBe(true);
    expect(tight.offPlanWinPnl).toBe(30);
    expect(tight.planOnlyPnl).toBe(0);
    expect(planAdherence(trades, 40).breachesThreshold).toBe(false);
  });
});

describe("ruleViolations", () => {
  it("counts a checklist rule as broken when its id is missing", () => {
    const rule = DEFAULT_SETTINGS.rulesChecklist[0];
    const violations = ruleViolations(
      [
        trade({ id: "1", ruleChecks: [], exitPrice: 80, outcome: "loss" }),
        trade({ id: "2", ruleChecks: [rule.id], exitPrice: 110 }),
      ],
      DEFAULT_SETTINGS,
    );
    const hit = violations.find((item) => item.id === rule.id);
    expect(hit?.count).toBe(1);
    expect(hit?.pnl).toBe(-20);
    expect(hit?.repeat).toBe(false);
  });
});

describe("maxDrawdown", () => {
  it("measures the deepest peak-to-trough fall in entry order", () => {
    const report = maxDrawdown([
      trade({ id: "1", seq: 1, entryAt: "2026-01-02T09:00", exitPrice: 110 }),
      trade({ id: "2", seq: 2, entryAt: "2026-01-03T09:00", exitPrice: 120 }),
      trade({
        id: "3",
        seq: 3,
        entryAt: "2026-01-04T09:00",
        exitPrice: 70,
        outcome: "loss",
      }),
    ]);
    expect(report.amount).toBe(30);
    expect(report.peak).toBe(30);
    expect(report.trough).toBe(0);
    expect(report.toTrade?.id).toBe("3");
  });
});

describe("detectDrift", () => {
  it("needs two full windows and then compares the recent one with everything before it", () => {
    expect(detectDrift([trade(), trade()], 2)).toBeNull();
    const trades = [
      trade({ id: "1", seq: 1, entryAt: "2026-01-01T09:00", exitPrice: 110 }),
      trade({ id: "2", seq: 2, entryAt: "2026-01-02T09:00", exitPrice: 110 }),
      trade({
        id: "3",
        seq: 3,
        entryAt: "2026-01-03T09:00",
        exitPrice: 90,
        outcome: "loss",
      }),
      trade({
        id: "4",
        seq: 4,
        entryAt: "2026-01-04T09:00",
        exitPrice: 90,
        outcome: "loss",
      }),
    ];
    const drift = detectDrift(trades, 2);
    expect(drift?.expectancyDelta).toBe(-20);
    expect(drift?.recent.netPnl).toBe(-20);
    expect(drift?.baseline.netPnl).toBe(20);
  });
});

describe("dayPatterns", () => {
  it("counts a green day followed by a red day as giveback", () => {
    const patterns = dayPatterns([
      trade({ id: "1", entryAt: "2026-01-02T09:00", exitPrice: 110 }),
      trade({
        id: "2",
        entryAt: "2026-01-03T09:00",
        exitPrice: 95,
        outcome: "loss",
      }),
      trade({
        id: "3",
        entryAt: "2026-01-04T09:00",
        exitPrice: 95,
        outcome: "loss",
      }),
    ]);
    expect(patterns.greenDays).toBe(1);
    expect(patterns.redDays).toBe(2);
    expect(patterns.longestRedStreak).toBe(2);
    expect(patterns.givebackDays).toBe(1);
    expect(patterns.givebackCost).toBe(-5);
  });
});
