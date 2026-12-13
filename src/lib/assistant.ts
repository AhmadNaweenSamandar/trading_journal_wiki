import { weekStart } from "./format";
import { dateOf, sortChronologically } from "./metrics";
import type { Trade } from "./types";

/** How many back-and-forth turns the model is allowed to see. */
const HISTORY_TURNS = 6;
const QUESTION_LIMIT = 1000;
const SUMMARY_LIMIT = 4000;

export interface ChatTurn {
  role: "user" | "assistant";
  content: string;
}

export interface WeekPacket {
  week: string;
  /** Trades that had at least one written sentence. */
  count: number;
  text: string;
}

export type AssistantRequest =
  | { ok: true; mode: "summarize"; week: string }
  | { ok: true; mode: "ask"; week: string; summary: string; messages: ChatTurn[] }
  | { ok: false; error: string };

/**
 * The only text the model is allowed to see for a week: the sentences the
 * trader wrote. Prices and P&L stay out so the model cannot invent a number
 * the journal already computes exactly.
 */
export function buildWeekPacket(trades: Trade[], week: string): WeekPacket {
  const lines: string[] = [];
  let count = 0;

  for (const trade of sortChronologically(trades)) {
    if (weekStart(dateOf(trade)) !== week) continue;
    const entry = trade.tradeReason?.trim() ?? "";
    const exit = trade.exitReason?.trim() ?? "";
    const lesson = trade.lesson?.trim() ?? "";
    if (!entry && !exit && !lesson) continue;

    count += 1;
    const head = [`#${trade.seq} ${trade.coin}`.trim(), trade.direction, trade.outcome, dateOf(trade)]
      .filter(Boolean)
      .join(" · ");
    const body = [
      entry ? `Entry: ${entry}` : "",
      exit ? `Exit: ${exit}` : "",
      lesson ? `Lesson: ${lesson}` : "",
    ].filter(Boolean);
    lines.push([head, ...body].join("\n"));
  }

  return { week, count, text: lines.join("\n\n") };
}

export function parseAssistantRequest(input: unknown): AssistantRequest {
  const raw = (input ?? {}) as Record<string, unknown>;
  const week = typeof raw.week === "string" ? raw.week.trim() : "";
  if (!/^\d{4}-\d{2}-\d{2}$/.test(week)) {
    return { ok: false, error: "A valid week is required." };
  }

  if (raw.mode === "summarize") return { ok: true, mode: "summarize", week };
  if (raw.mode !== "ask") return { ok: false, error: "Choose summarize or ask." };

  const summary = typeof raw.summary === "string" ? raw.summary.trim() : "";
  if (!summary) {
    return { ok: false, error: "Summarize the week before asking a question." };
  }

  const messages = clampHistory(raw.messages);
  const last = messages[messages.length - 1];
  if (!last || last.role !== "user" || !last.content) {
    return { ok: false, error: "A question is required." };
  }

  return {
    ok: true,
    mode: "ask",
    week,
    summary: summary.slice(0, SUMMARY_LIMIT),
    messages,
  };
}

export function assistantMessages(
  packet: WeekPacket,
  request: Exclude<AssistantRequest, { ok: false }>,
): Array<{ role: "system" | "user" | "assistant"; content: string }> {
  const system = [
    "You are the weekly review assistant for a private trading journal.",
    "You may use only the notes below, and the summary when one is included.",
    "The notes are one sentence each: why the trader entered, why they exited, and the lesson.",
    "Do not invent prices, P&L, win rates, or advice that is not written in the notes.",
    "If the notes do not answer the question, say so in one sentence.",
    "Keep the trader's wording when you quote a lesson.",
    "Write plain sentences. No preamble.",
    "",
    `Week of ${packet.week}`,
    packet.text,
  ];

  if (request.mode === "summarize") {
    return [
      { role: "system", content: system.join("\n") },
      {
        role: "user",
        content:
          "Summarize this week. Group the lessons, entry reasons, and exit reasons that repeat. Say how many trades mentioned each theme. Skip a one-off unless it is the only note. Four to eight sentences.",
      },
    ];
  }

  system.push("", "Summary already written for this week:", request.summary);
  return [{ role: "system", content: system.join("\n") }, ...request.messages];
}

function clampHistory(value: unknown): ChatTurn[] {
  if (!Array.isArray(value)) return [];
  const turns: ChatTurn[] = [];
  for (const item of value) {
    const turn = (item ?? {}) as Record<string, unknown>;
    if (turn.role !== "user" && turn.role !== "assistant") continue;
    const content = typeof turn.content === "string" ? turn.content.trim() : "";
    if (!content) continue;
    turns.push({ role: turn.role, content: content.slice(0, QUESTION_LIMIT) });
  }
  return turns.slice(-HISTORY_TURNS);
}
