"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";

import type { ChatTurn } from "@/lib/assistant";

const PROMPTS = ["What kept repeating?", "What did I say I would change?"];

export function WeekAssistant({
  week,
  hasNotes,
  hasWeekNote,
}: {
  week: string;
  hasNotes: boolean;
  hasWeekNote: boolean;
}) {
  const router = useRouter();
  const [summary, setSummary] = useState("");
  const [messages, setMessages] = useState<ChatTurn[]>([]);
  const [question, setQuestion] = useState("");
  const [busy, setBusy] = useState<"summary" | "ask" | "save" | null>(null);
  const [error, setError] = useState("");
  const [noteSaved, setNoteSaved] = useState(hasWeekNote);

  useEffect(() => {
    setSummary("");
    setMessages([]);
    setQuestion("");
    setError("");
    setNoteSaved(hasWeekNote);
    // Saving the summary refreshes the page and updates hasWeekNote. That must
    // not wipe the conversation, so only a different week resets the panel.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [week]);

  async function readStream(
    mode: "summarize" | "ask",
    history: ChatTurn[],
    onChunk: (text: string) => void,
  ): Promise<string> {
    const response = await fetch("/api/assistant", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        week,
        mode,
        summary: mode === "ask" ? summary : undefined,
        messages: mode === "ask" ? history : undefined,
      }),
    });

    const type = response.headers.get("content-type") ?? "";
    if (!response.ok || type.includes("json")) {
      const body = (await response.json().catch(() => ({}))) as { error?: string };
      throw new Error(body.error ?? "The assistant could not answer.");
    }
    if (!response.body) throw new Error("The assistant returned an empty answer.");

    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let text = "";
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      text += decoder.decode(value, { stream: true });
      onChunk(text);
    }
    text += decoder.decode();
    return text.trim();
  }

  async function summarize() {
    setBusy("summary");
    setError("");
    setSummary("");
    setMessages([]);
    try {
      const text = await readStream("summarize", [], setSummary);
      setSummary(text);
      if (!text) setError("The model returned an empty summary.");
    } catch (caught) {
      setSummary("");
      setError((caught as Error).message);
    } finally {
      setBusy(null);
    }
  }

  async function ask(text: string) {
    const content = text.trim();
    if (!content || busy || !summary) return;
    const history: ChatTurn[] = [...messages, { role: "user", content }];
    setQuestion("");
    setError("");
    setBusy("ask");
    setMessages([...history, { role: "assistant", content: "" }]);
    try {
      const answer = await readStream("ask", history, (partial) => {
        setMessages([...history, { role: "assistant", content: partial }]);
      });
      setMessages([...history, { role: "assistant", content: answer }]);
      if (!answer) setError("The model returned an empty answer.");
    } catch (caught) {
      setMessages(history);
      setError((caught as Error).message);
    } finally {
      setBusy(null);
    }
  }

  async function saveSummary() {
    if (!summary.trim() || busy) return;
    if (noteSaved && !window.confirm("Replace this week's notes with the summary?")) return;
    setBusy("save");
    setError("");
    try {
      const response = await fetch("/api/week-notes", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ weekStart: week, body: summary.trim() }),
      });
      if (!response.ok) {
        const body = (await response.json().catch(() => ({}))) as { errors?: string[] };
        throw new Error(body.errors?.[0] ?? "Could not save the summary.");
      }
      setNoteSaved(true);
      router.refresh();
    } catch (caught) {
      setError((caught as Error).message);
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() => void summarize()}
          disabled={!hasNotes || busy !== null}
          className="rounded-lg bg-sky-500 px-4 py-2 text-sm font-semibold text-slate-950 hover:bg-sky-400 disabled:opacity-50"
        >
          {busy === "summary" ? "Summarizing..." : "Summarize this week"}
        </button>
        {summary ? (
          <button
            type="button"
            onClick={() => void saveSummary()}
            disabled={busy !== null}
            className="rounded-lg border border-sky-500/30 px-3 py-2 text-sm text-slate-300 hover:bg-sky-400/20 hover:text-sky-100 disabled:opacity-50"
          >
            {busy === "save" ? "Saving..." : "Save into this week's notes"}
          </button>
        ) : null}
      </div>

      {!hasNotes ? (
        <p className="text-sm text-slate-500">
          Write an entry reason, an exit reason, or a lesson on a trade this week. Then
          the assistant has something to read.
        </p>
      ) : null}

      {error ? (
        <div className="rounded-lg border border-rose-500/40 bg-rose-500/10 p-3 text-sm text-rose-300">
          {error}
        </div>
      ) : null}

      {summary ? (
        <div className="rounded-lg border border-sky-500/20 px-4 py-3">
          <p className="label">Summary</p>
          <p className="mt-2 whitespace-pre-wrap text-sm leading-relaxed text-slate-200">
            {summary}
          </p>
        </div>
      ) : null}

      {summary ? (
        <div className="space-y-3">
          {messages.length > 0 ? (
            <ol className="max-h-80 space-y-3 overflow-y-auto">
              {messages.map((turn, index) => (
                <li
                  key={`${turn.role}-${index}`}
                  className={`rounded-lg px-4 py-3 text-sm leading-relaxed ${
                    turn.role === "user"
                      ? "bg-sky-500/10 text-slate-200"
                      : "border border-sky-500/20 text-slate-300"
                  }`}
                >
                  <p className="label">{turn.role === "user" ? "You" : "Assistant"}</p>
                  <p className="mt-1.5 whitespace-pre-wrap">
                    {turn.content || (busy === "ask" ? "Thinking..." : "")}
                  </p>
                </li>
              ))}
            </ol>
          ) : (
            <div className="flex flex-wrap gap-2">
              {PROMPTS.map((prompt) => (
                <button
                  key={prompt}
                  type="button"
                  onClick={() => void ask(prompt)}
                  disabled={busy !== null}
                  className="rounded-full border border-sky-500/30 px-3 py-1 text-xs text-slate-400 hover:bg-sky-400/20 hover:text-sky-100 disabled:opacity-50"
                >
                  {prompt}
                </button>
              ))}
            </div>
          )}

          <form
            onSubmit={(event) => {
              event.preventDefault();
              void ask(question);
            }}
            className="flex gap-2"
          >
            <input
              value={question}
              onChange={(event) => setQuestion(event.target.value)}
              placeholder="Ask about this week's summary"
              disabled={busy !== null}
              className="field"
            />
            <button
              type="submit"
              disabled={busy !== null || !question.trim()}
              className="shrink-0 rounded-lg bg-sky-500 px-4 py-2 text-sm font-semibold text-slate-950 hover:bg-sky-400 disabled:opacity-50"
            >
              {busy === "ask" ? "Answering..." : "Ask"}
            </button>
          </form>
        </div>
      ) : null}
    </div>
  );
}
