import { describe, expect, it, vi } from "vitest";

import { DEFAULT_SETTINGS } from "./taxonomy";
import {
  decodedByteLength,
  inspectScreenshotDataUrl,
  MAX_SCREENSHOT_DATA_URL_CHARS,
  screenshotNameFromUrl,
} from "./screenshots";
import { detectSheet, exportTrades, loadSpreadsheetLibrary, mechanicalKeyFor } from "./spreadsheet";

const PNG =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";

describe("screenshot uploads", () => {
  it("accepts a png data url and rejects the wrong type", () => {
    const accepted = inspectScreenshotDataUrl(`data:image/png;base64,${PNG}`);
    expect(accepted.ok).toBe(true);
    expect(decodedByteLength(PNG)).toBeGreaterThan(0);
    expect(inspectScreenshotDataUrl("hello").ok).toBe(false);
    expect(inspectScreenshotDataUrl("data:image/svg+xml;base64,PHN2Zy8+").ok).toBe(false);
  });

  it("rejects a data url whose payload is over the size ceiling", () => {
    const huge = `data:image/png;base64,${"A".repeat(MAX_SCREENSHOT_DATA_URL_CHARS)}`;
    const rejected = inspectScreenshotDataUrl(huge);
    expect(rejected.ok).toBe(false);
    if (!rejected.ok) expect(rejected.status).toBe(413);
  });

  it("only accepts a local screenshot file name", () => {
    expect(screenshotNameFromUrl("/api/screenshots/abc123.png")).toBe("abc123.png");
    expect(screenshotNameFromUrl("/api/screenshots/../trades.json")).toBeNull();
    expect(screenshotNameFromUrl("https://example.com/abc.png")).toBeNull();
  });
});

describe("spreadsheet parsing", () => {
  it("maps headers without opening a workbook", () => {
    expect(mechanicalKeyFor("Entry Price")).toBe("entryPrice");
    expect(mechanicalKeyFor("Coin")).toBe("coin");
  });

  it("refuses to parse or export a workbook on the server", async () => {
    await expect(loadSpreadsheetLibrary()).rejects.toThrow(/browser/i);
    await expect(detectSheet(new ArrayBuffer(8))).rejects.toThrow(/browser/i);
    await expect(exportTrades([], DEFAULT_SETTINGS)).rejects.toThrow(/browser/i);
  });

  it("parses a csv once a browser global is present", async () => {
    vi.stubGlobal("window", globalThis);
    try {
      const csv = "Coin,Quantity,Entry Price\nBTC,1,100\n";
      const bytes = new TextEncoder().encode(csv);
      const buffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
      const detected = await detectSheet(buffer);
      expect(detected?.rows).toHaveLength(1);
      expect(String(detected?.rows[0]?.coin)).toBe("BTC");
      expect(String(detected?.rows[0]?.quantity)).toBe("1");
      expect(String(detected?.rows[0]?.entryPrice)).toBe("100");
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
