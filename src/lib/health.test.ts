import { describe, expect, it } from "vitest";

import {
  buildReadiness,
  computeBaseline,
  normalizeBiometrics,
  readinessVsResults,
} from "./health";
import type { Biometrics } from "./types";
import { trade } from "../test/trade";

function bio(date: string, extra: Partial<Biometrics> = {}): Biometrics {
  return {
    id: date,
    date,
    source: "manual",
    createdAt: "",
    updatedAt: "",
    recoveryPct: null,
    hrv: null,
    restingHeartRate: null,
    respiratoryRate: null,
    sleepDebtMinutes: null,
    swsMinutes: null,
    remMinutes: null,
    totalSleepMinutes: null,
    strainYesterday: null,
    strainTarget: null,
    note: "",
    ...extra,
  };
}

describe("normalizeBiometrics", () => {
  it("requires a date and clamps readings into their ranges", () => {
    const blank = normalizeBiometrics({});
    expect(blank.errors).toContain("A valid date is required.");

    const draft = normalizeBiometrics({
      date: "2026-06-03",
      source: "whoop",
      recoveryPct: 150,
      hrv: -4,
    }).draft;
    expect(draft.source).toBe("whoop");
    expect(draft.recoveryPct).toBe(100);
    expect(draft.hrv).toBe(0);
  });
});

describe("computeBaseline", () => {
  it("ignores the morning being scored and keeps the days before it", () => {
    const baseline = computeBaseline(
      [
        bio("2026-06-01", { hrv: 40 }),
        bio("2026-06-14", { hrv: 999 }),
      ],
      "2026-06-14",
    );
    expect(baseline.days).toBe(1);
    expect(baseline.hrv).toBe(40);
    expect(baseline.reliable).toBe(false);
  });
});

describe("buildReadiness", () => {
  it("caps decision making when debt and deep sleep are both off", () => {
    const history = [
      bio("2026-06-01", { swsMinutes: 100 }),
      bio("2026-06-02", { swsMinutes: 100 }),
    ];
    const today = bio("2026-06-03", { sleepDebtMinutes: 120, swsMinutes: 50 });
    const report = buildReadiness(today, [...history, today]);
    const decision = report.scores.find((score) => score.key === "decision");
    expect(decision?.score).toBe(35);
    expect(decision?.flags[0]).toMatch(/Sleep debt/);
    expect(report.risk.multiplier).toBe(0.5);
    expect(report.risk.lockout).toBe(false);
  });

  it("locks the day out when discipline drops below 34", () => {
    const history = [bio("2026-06-01", { hrv: 80 }), bio("2026-06-02", { hrv: 80 })];
    const today = bio("2026-06-03", { hrv: 40, recoveryPct: 20 });
    const report = buildReadiness(today, [...history, today]);
    expect(report.scores.find((score) => score.key === "discipline")?.score).toBe(30);
    expect(report.risk.lockout).toBe(true);
    expect(report.risk.multiplier).toBe(0);
  });
});

describe("readinessVsResults", () => {
  it("groups the day's trades by the governing score", () => {
    const ready = bio("2026-06-01", { sleepDebtMinutes: 0 });
    const spent = bio("2026-06-02", { sleepDebtMinutes: 180 });
    const rows = readinessVsResults(
      [ready, spent],
      [
        trade({ entryAt: "2026-06-01T09:00", exitPrice: 110 }),
        trade({
          entryAt: "2026-06-02T09:00",
          exitPrice: 90,
          outcome: "loss",
        }),
      ],
    );
    expect(rows.find((row) => row.band === "optimal")).toMatchObject({
      trades: 1,
      netPnl: 10,
    });
    expect(rows.find((row) => row.band === "compromised")).toMatchObject({
      trades: 1,
      netPnl: -10,
    });
  });
});
