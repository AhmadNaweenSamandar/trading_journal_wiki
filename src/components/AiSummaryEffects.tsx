import type { ReactNode } from "react";

import { Panel } from "@/components/ui";

export const AI_REVEAL_SPREAD_MS = 1550;

export function AiSummaryPanel({
  title,
  description,
  state = "idle",
  children,
}: {
  title: string;
  description: string;
  state?: "idle" | "loading" | "ready";
  children: ReactNode;
}) {
  return (
    <Panel
      title={title}
      description={description}
      className={`ai-summary-card ai-summary-card--${state} mb-4`}
      action={state !== "idle" ? (
        <span className="ai-summary-badge">
          <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.65" strokeLinejoin="round" className="size-3.5">
            <path d="M10 3l2.1 5.9L18 11l-5.9 2.1L10 19l-2.1-5.9L2 11l5.9-2.1L10 3Z" />
            <path d="m19 2 .8 2.2L22 5l-2.2.8L19 8l-.8-2.2L16 5l2.2-.8L19 2Zm1 12 .8 2.2L23 17l-2.2.8L20 20l-.8-2.2L17 17l2.2-.8L20 14Z" />
          </svg>
          {state === "loading" ? "Local AI" : "AI generated"}
        </span>
      ) : undefined}
    >
      {children}
    </Panel>
  );
}

/** Reveal the completed text without changing its layout or requiring client JavaScript. */
export function AiRevealText({
  text,
  startMs = 0,
  spreadMs = AI_REVEAL_SPREAD_MS,
}: {
  text: string;
  startMs?: number;
  spreadMs?: number;
}) {
  const words = text.match(/\S+\s*/g) ?? [];
  const step = Math.min(85, spreadMs / Math.max(1, words.length - 1));
  return words.map((word, index) => (
    <span
      key={index}
      className="ai-summary-word"
      style={{ animationDelay: `${Math.round(startMs + step * index)}ms` }}
    >
      {word}
    </span>
  ));
}
