import { describe, expect, it } from "vitest";

import { DEFAULT_SETTINGS } from "./taxonomy";
import { normalizeSettings, normalizeTrade } from "./validate";

const settings = DEFAULT_SETTINGS;

function valid(extra: Record<string, unknown> = {}) {
  return normalizeTrade(
    {
      coin: "btc",
      strategy: "ChoCH Break",
      quantity: 1,
      entryPrice: 100,
      exitPrice: 110,
      entryAt: "2026-01-02T09:00",
      exitAt: "2026-01-02T10:00",
      ...extra,
    },
    settings,
  );
}

describe("normalizeTrade", () => {
  it("derives the grade, the rule score, and the outcome from the inputs", () => {
    const quality = settings.qualityChecklist.map((item) => item.id);
    const rules = settings.rulesChecklist.map((item) => item.id);
    const full = valid({ qualityChecks: quality, ruleChecks: rules });
    expect(full.errors).toEqual([]);
    expect(full.draft.coin).toBe("BTC");
    expect(full.draft.grade).toBe("A");
    expect(full.draft.rulesFollowed).toBe(true);
    expect(full.draft.outcome).toBe("win");

    const six = valid({ qualityChecks: quality.slice(0, 6) });
    expect(six.draft.grade).toBe("B");
    expect(six.draft.qualityScore).toBe(75);

    const five = valid({ qualityChecks: quality.slice(0, 5) });
    expect(five.draft.grade).toBe("C");
  });

  it("follows the money unless the trader called the trade breakeven", () => {
    expect(valid({ outcome: "loss" }).draft.outcome).toBe("win");
    expect(valid({ outcome: "breakeven" }).draft.outcome).toBe("breakeven");
    expect(valid({ direction: "short", exitPrice: 90 }).draft.outcome).toBe("win");
  });

  it("rejects a trade that cannot be priced", () => {
    const missing = valid({ coin: "  ", quantity: 0, entryPrice: 0 });
    expect(missing.errors).toEqual(
      expect.arrayContaining([
        "Coin is required.",
        "Quantity must be greater than zero.",
        "Entry price must be greater than zero.",
      ]),
    );
  });

  it("keeps an imported flat row that the sheet already labeled", () => {
    const imported = normalizeTrade(
      {
        coin: "ETH",
        quantity: 1,
        entryPrice: 10,
        exitPrice: 0,
        entryAt: "2026-01-02T09:00",
        exitAt: "",
        outcome: "win",
      },
      settings,
      { imported: true },
    );
    expect(imported.errors).toEqual([]);
    expect(imported.draft.strategy).toBe(settings.strategies[0]);
    expect(imported.draft.exitPrice).toBe(10);
    expect(imported.draft.exitAt).toBe("2026-01-02T09:00");
    expect(imported.draft.outcome).toBe("win");
  });

  it("treats an unknown direction as long", () => {
    expect(valid({ direction: "sideways" }).draft.direction).toBe("long");
    expect(valid({ direction: "short" }).draft.direction).toBe("short");
  });
});

describe("normalizeSettings", () => {
  it("drops blank labels and falls back when a threshold is not positive", () => {
    const next = normalizeSettings({
      strategies: ["", "Break"],
      coins: ["eth", ""],
      minSampleSize: 0,
      qualityChecklist: [{ id: "", label: "Bias aligned" }, { label: "" }],
    });
    expect(next.strategies).toEqual(["Break"]);
    expect(next.coins).toEqual(["ETH"]);
    expect(next.minSampleSize).toBe(DEFAULT_SETTINGS.minSampleSize);
    expect(next.qualityChecklist).toEqual([
      { id: expect.stringMatching(/^q_/), label: "Bias aligned" },
    ]);
  });
});
