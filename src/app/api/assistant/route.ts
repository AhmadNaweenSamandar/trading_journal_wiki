import { NextResponse } from "next/server";

import { assistantMessages, buildWeekPacket, parseAssistantRequest } from "@/lib/assistant";
import { getTrades } from "@/lib/db";
import { OllamaError, streamOllama } from "@/lib/ollama";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const EMPTY =
  "Nothing was written this week. The assistant only reads entry reasons, exit reasons, and lessons.";

export async function POST(request: Request) {
  let payload: unknown;
  try {
    payload = await request.json();
  } catch {
    return NextResponse.json({ error: "A valid week is required." }, { status: 400 });
  }

  const parsed = parseAssistantRequest(payload);
  if (!parsed.ok) {
    return NextResponse.json({ error: parsed.error }, { status: 400 });
  }

  const packet = buildWeekPacket(await getTrades(), parsed.week);
  if (!packet.text) {
    return NextResponse.json({ error: EMPTY }, { status: 400 });
  }

  try {
    const stream = await streamOllama(
      assistantMessages(packet, parsed),
      parsed.mode === "summarize" ? 500 : 400,
    );
    return new Response(stream, {
      headers: {
        "Content-Type": "text/plain; charset=utf-8",
        "Cache-Control": "no-store",
      },
    });
  } catch (error) {
    if (error instanceof OllamaError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    throw error;
  }
}
