import { mkdtempSync } from "node:fs";
import { promises as fs } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import { afterAll, beforeEach, describe, expect, it } from "vitest";

import {
  getTrades,
  readScreenshot,
  resetJournalStateForTests,
  saveNotes,
  saveScreenshot,
  updatePremarkets,
  updateTrades,
} from "./db";
import { ScreenshotTooLargeError, MAX_SCREENSHOT_BYTES } from "./screenshots";
import type { Note, Premarket } from "./types";
import { trade } from "../test/trade";

const dir = mkdtempSync(path.join(tmpdir(), "journal-"));
process.env.JOURNAL_DATA_DIR = dir;

const PNG =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";

const note: Note = {
  slug: "a",
  title: "A",
  category: "Notes",
  summary: "",
  body: "",
  tags: [],
  updatedAt: "2026-01-01T00:00:00.000Z",
  pinned: false,
};

function plan(screenshot: string): Premarket {
  return {
    id: "2026-06-03",
    date: "2026-06-03",
    day: "Wednesday",
    createdAt: "",
    updatedAt: "",
    yesterdayMovement: "",
    candles: [
      { id: "c1", label: "Daily candle", screenshot, note: "", bias: "neutral" },
    ],
    dayBias: "neutral",
    dayBiasNote: "",
    levels: [],
    events: [],
  };
}

function fileName(url: string): string {
  return url.slice("/api/screenshots/".length);
}

async function backupNames(prefix: string): Promise<string[]> {
  try {
    const names = await fs.readdir(path.join(dir, "backups"));
    return names.filter((name) => name.startsWith(prefix));
  } catch {
    return [];
  }
}

beforeEach(async () => {
  resetJournalStateForTests();
  await fs.rm(dir, { recursive: true, force: true });
  await fs.mkdir(dir, { recursive: true });
});

afterAll(async () => {
  await fs.rm(dir, { recursive: true, force: true });
});

describe("trade sequence migration", () => {
  it("assigns missing sequence numbers once and does not write on later reads", async () => {
    await fs.writeFile(
      path.join(dir, "trades.json"),
      JSON.stringify([
        { id: "keep", seq: 3, coin: "BTC" },
        { id: "old", coin: "ETH" },
      ]),
    );

    const first = await getTrades();
    expect(first.map((item) => [item.id, item.seq])).toEqual([
      ["keep", 3],
      ["4", 4],
    ]);
    expect(await backupNames("trades-")).toHaveLength(1);

    const settled = await fs.readFile(path.join(dir, "trades.json"), "utf8");
    resetJournalStateForTests();
    const second = await getTrades();
    expect(second.map((item) => item.seq)).toEqual([3, 4]);
    expect(await fs.readFile(path.join(dir, "trades.json"), "utf8")).toBe(settled);
    expect(await backupNames("trades-")).toHaveLength(1);
  });

  it("leaves a journal that already has sequence numbers untouched", async () => {
    const body = `${JSON.stringify([{ id: "abc", seq: 3, coin: "BTC" }], null, 2)}\n`;
    await fs.writeFile(path.join(dir, "trades.json"), body);
    await getTrades();
    expect(await fs.readFile(path.join(dir, "trades.json"), "utf8")).toBe(body);
    expect(await backupNames("trades-")).toEqual([]);
  });

  it("does not replace a file that cannot be parsed", async () => {
    await fs.writeFile(path.join(dir, "trades.json"), "{");
    await expect(getTrades()).rejects.toThrow();
    expect(await fs.readFile(path.join(dir, "trades.json"), "utf8")).toBe("{");
  });
});

describe("journal writes", () => {
  it("keeps both trades when two saves overlap", async () => {
    await getTrades();
    const pause = () => new Promise((resolve) => setTimeout(resolve, 30));
    await Promise.all([
      updateTrades(async (trades) => {
        await pause();
        return { ok: true, value: [...trades, trade({ id: "a", seq: 1, coin: "BTC" })] };
      }),
      updateTrades(async (trades) => {
        await pause();
        return { ok: true, value: [...trades, trade({ id: "b", seq: 2, coin: "ETH" })] };
      }),
    ]);
    expect((await getTrades()).map((item) => item.id).sort()).toEqual(["a", "b"]);
  });

  it("does not back up a rejected write, and does back up notes", async () => {
    await getTrades();
    const rejected = await updateTrades(() => ({
      ok: false,
      status: 404,
      body: { error: "Not found" },
    }));
    expect(rejected.ok).toBe(false);
    expect(await backupNames("trades-")).toEqual([]);

    await saveNotes([note]);
    await saveNotes([{ ...note, title: "B" }]);
    expect((await backupNames("notes-")).length).toBeGreaterThanOrEqual(1);
  });
});

describe("screenshots", () => {
  it("removes a chart when the trade that used it is gone", async () => {
    const url = await saveScreenshot(PNG, "png");
    await updateTrades(() => ({
      ok: true,
      value: [trade({ screenshots: { exit1m: url, exit15m: "" } })],
    }));
    expect(await readScreenshot(fileName(url))).not.toBeNull();

    await updateTrades(() => ({ ok: true, value: [] }));
    expect(await readScreenshot(fileName(url))).toBeNull();
  });

  it("keeps a chart that a premarket plan still references", async () => {
    const url = await saveScreenshot(PNG, "png");
    await updateTrades(() => ({
      ok: true,
      value: [trade({ screenshots: { exit1m: url, exit15m: "" } })],
    }));
    await updatePremarkets(() => ({ ok: true, value: [plan(url)] }));
    await updateTrades(() => ({ ok: true, value: [] }));
    expect(await readScreenshot(fileName(url))).not.toBeNull();

    await updatePremarkets(() => ({ ok: true, value: [] }));
    expect(await readScreenshot(fileName(url))).toBeNull();
  });

  it("drops the previous chart when an edit points at a new one", async () => {
    const first = await saveScreenshot(PNG, "png");
    const second = await saveScreenshot(PNG, "png");
    await updateTrades(() => ({
      ok: true,
      value: [trade({ screenshots: { exit1m: first, exit15m: "" } })],
    }));
    await updateTrades((trades) => ({
      ok: true,
      value: trades.map((item) => ({
        ...item,
        screenshots: { exit1m: second, exit15m: "" },
      })),
    }));
    expect(await readScreenshot(fileName(first))).toBeNull();
    expect(await readScreenshot(fileName(second))).not.toBeNull();
  });

  it("rejects an image over 8 MB and a non-image extension", async () => {
    const oversized = Buffer.alloc(MAX_SCREENSHOT_BYTES + 1).toString("base64");
    await expect(saveScreenshot(oversized, "png")).rejects.toBeInstanceOf(
      ScreenshotTooLargeError,
    );
    await expect(saveScreenshot(PNG, "html")).rejects.toThrow(/unsupported/i);
    expect(await readScreenshot("../trades.json")).toBeNull();
  });
});
