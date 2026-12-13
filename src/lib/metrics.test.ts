import { describe, expect, it } from "vitest";

import {
  computeStats,
  computedR,
  dateOf,
  equityCurve,
  holdMinutes,
  netPnl,
  outcomeOf,
  planCapture,
  rMultiple,
  riskDiscipline,
} from "./metrics";
import { trade } from "../test/trade";

describe("netPnl", () => {
  it("subtracts fees from a long and a short", () => {
    expect(netPnl(trade({ quantity: 2, exitPrice: 110, tradingFee: 5 }))).toBe(15);
    expect(
      netPnl(
        trade({
          direction: "short",
          quantity: 2,
          entryPrice: 100,
          exitPrice: 90,
          tradingFee: 1,
        }),
      ),
    ).toBe(19);
  });
});

describe("outcomeOf", () => {
  it("treats a penny of noise as breakeven", () => {
    expect(outcomeOf(0.02)).toBe("win");
    expect(outcomeOf(-0.02)).toBe("loss");
    expect(outcomeOf(0.005)).toBe("breakeven");
  });
});

describe("R multiples", () => {
  it("measures a loss against the risk actually taken", () => {
    const loss = trade({
      outcome: "loss",
      exitPrice: 70,
      plannedRisk: 100,
      actualRisk: 40,
    });
    expect(netPnl(loss)).toBeLessThan(0);
    expect(computedR(loss)).toBeCloseTo(-0.4);
  });

  it("measures a win against planned risk and honors an override", () => {
    const win = trade({ exitPrice: 130, plannedRisk: 100, tradingFee: 0 });
    expect(computedR(win)).toBeCloseTo(0.3);
    expect(rMultiple(trade({ realizedR: 2.5, exitPrice: 130 }))).toBe(2.5);
    expect(computedR(trade({ outcome: "breakeven", plannedRisk: 100 }))).toBe(0);
  });

  it("caps plan capture at the planned reward", () => {
    expect(planCapture(trade({ plannedRr: "1:3", realizedR: 1.5 }))).toBeCloseTo(0.5);
    expect(planCapture(trade({ plannedRr: "1:3", realizedR: 9 }))).toBe(1);
  });
});

describe("riskDiscipline", () => {
  it("flags over-risking and leaves under-risking as a separate tone", () => {
    const over = riskDiscipline(trade({ plannedRisk: 100, actualRisk: 150 }));
    expect(over?.tone).toBe("over");
    expect(over?.deviation).toBeCloseTo(50);

    const onPlan = riskDiscipline(trade({ plannedRisk: 100, actualRisk: 100.2 }));
    expect(onPlan?.tone).toBe("on-plan");

    const under = riskDiscipline(trade({ plannedRisk: 100, actualRisk: 0 }));
    expect(under?.tone).toBe("under");
    expect(under?.score).toBeCloseTo(100);
  });
});

describe("computeStats", () => {
  it("builds expectancy from net results and leaves profit factor open when nothing was lost", () => {
    const stats = computeStats([
      trade({ id: "1", exitPrice: 200, tradingFee: 0 }),
      trade({ id: "2", seq: 2, exitPrice: 60, outcome: "loss", tradingFee: 0 }),
    ]);
    expect(stats.netPnl).toBe(60);
    expect(stats.wins).toBe(1);
    expect(stats.losses).toBe(1);
    expect(stats.profitFactor).toBeCloseTo(2.5);
    expect(stats.expectancy).toBeCloseTo(30);

    const winners = computeStats([trade({ exitPrice: 150 })]);
    expect(winners.profitFactor).toBeNull();
  });
});

describe("equity and time", () => {
  it("keeps the calendar date on the timestamp prefix and sums the curve in entry order", () => {
    expect(dateOf(trade({ entryAt: "2026-01-02T23:30" }))).toBe("2026-01-02");
    expect(
      holdMinutes(trade({ entryAt: "2026-01-02T09:00", exitAt: "2026-01-02T10:30" })),
    ).toBe(90);

    const curve = equityCurve([
      trade({ seq: 2, entryAt: "2026-01-03T09:00", exitPrice: 90, outcome: "loss" }),
      trade({ seq: 1, entryAt: "2026-01-02T09:00", exitPrice: 110 }),
    ]);
    expect(curve.map((point) => point.seq)).toEqual([1, 2]);
    expect(curve.map((point) => point.equity)).toEqual([10, 0]);
  });
});
