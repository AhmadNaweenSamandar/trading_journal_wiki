import type { Premarket, Trade } from "./types";

/** Decoded image ceiling. Chart pastes larger than this are rejected. */
export const MAX_SCREENSHOT_BYTES = 8 * 1024 * 1024;

/**
 * A data URL is the base64 payload plus a short prefix. Base64 expands bytes
 * by 4/3, so this is the longest body we are willing to parse.
 */
export const MAX_SCREENSHOT_DATA_URL_CHARS =
  Math.ceil((MAX_SCREENSHOT_BYTES * 4) / 3) + 64;

export const SCREENSHOT_TOO_LARGE = "Image must be 8 MB or smaller.";

const EXTENSIONS: Record<string, string> = {
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/webp": "webp",
  "image/gif": "gif",
};

export class ScreenshotTooLargeError extends Error {
  constructor() {
    super(SCREENSHOT_TOO_LARGE);
    this.name = "ScreenshotTooLargeError";
  }
}

/** Byte length of a base64 payload, without allocating the decoded buffer. */
export function decodedByteLength(base64: string): number {
  const payload = base64.replace(/\s/g, "");
  if (!payload) return 0;
  const padding = payload.endsWith("==") ? 2 : payload.endsWith("=") ? 1 : 0;
  return Math.floor((payload.length * 3) / 4) - padding;
}

export type ScreenshotUpload =
  | { ok: true; extension: string; base64: string }
  | { ok: false; status: number; error: string };

/** Validates a pasted data URL before it is written to disk. */
export function inspectScreenshotDataUrl(dataUrl: string): ScreenshotUpload {
  if (dataUrl.length > MAX_SCREENSHOT_DATA_URL_CHARS) {
    return { ok: false, status: 413, error: SCREENSHOT_TOO_LARGE };
  }

  const match = /^data:([^;]+);base64,(.+)$/s.exec(dataUrl);
  if (!match) {
    return { ok: false, status: 400, error: "Expected an image data URL." };
  }

  const extension = EXTENSIONS[match[1]];
  if (!extension) {
    return {
      ok: false,
      status: 415,
      error: `Unsupported image type: ${match[1]}`,
    };
  }

  const base64 = match[2].replace(/\s/g, "");
  const size = decodedByteLength(base64);
  if (size <= 0) {
    return { ok: false, status: 400, error: "Expected an image data URL." };
  }
  if (size > MAX_SCREENSHOT_BYTES) {
    return { ok: false, status: 413, error: SCREENSHOT_TOO_LARGE };
  }

  return { ok: true, extension, base64 };
}

/** File name from a stored screenshot URL. Rejects anything that is not a local image. */
export function screenshotNameFromUrl(url: string): string | null {
  const match = /^\/api\/screenshots\/([a-z0-9]+\.(?:png|jpg|jpeg|webp|gif))$/i.exec(
    url.trim(),
  );
  return match ? match[1] : null;
}

type ShotSource = {
  screenshots?: { exit1m?: string; exit15m?: string };
};

type PlanSource = {
  candles?: Array<{ screenshot?: string }>;
};

/** Every screenshot file the journal still points at. */
export function collectScreenshotNames(
  trades: ReadonlyArray<ShotSource | Trade>,
  plans: ReadonlyArray<PlanSource | Premarket>,
): Set<string> {
  const names = new Set<string>();
  const add = (url: string | undefined) => {
    if (!url) return;
    const name = screenshotNameFromUrl(url);
    if (name) names.add(name);
  };

  for (const trade of trades) {
    add(trade.screenshots?.exit1m);
    add(trade.screenshots?.exit15m);
  }
  for (const plan of plans) {
    for (const candle of plan.candles ?? []) add(candle.screenshot);
  }
  return names;
}
