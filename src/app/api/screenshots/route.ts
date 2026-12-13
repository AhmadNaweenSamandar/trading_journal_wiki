import { NextResponse } from "next/server";

import { saveScreenshot } from "@/lib/db";
import {
  inspectScreenshotDataUrl,
  MAX_SCREENSHOT_DATA_URL_CHARS,
  SCREENSHOT_TOO_LARGE,
  ScreenshotTooLargeError,
} from "@/lib/screenshots";

/** Accepts a pasted image as a data URL and stores it next to the journal data. */
export async function POST(request: Request) {
  const declared = Number(request.headers.get("content-length"));
  if (Number.isFinite(declared) && declared > MAX_SCREENSHOT_DATA_URL_CHARS + 32) {
    return NextResponse.json({ error: SCREENSHOT_TOO_LARGE }, { status: 413 });
  }

  let dataUrl = "";
  try {
    const body = (await request.json()) as { dataUrl?: string };
    dataUrl = body.dataUrl ?? "";
  } catch {
    return NextResponse.json({ error: "Expected an image data URL." }, { status: 400 });
  }

  const inspected = inspectScreenshotDataUrl(dataUrl);
  if (!inspected.ok) {
    return NextResponse.json({ error: inspected.error }, { status: inspected.status });
  }

  try {
    const url = await saveScreenshot(inspected.base64, inspected.extension);
    return NextResponse.json({ url }, { status: 201 });
  } catch (error) {
    if (error instanceof ScreenshotTooLargeError) {
      return NextResponse.json({ error: error.message }, { status: 413 });
    }
    throw error;
  }
}
