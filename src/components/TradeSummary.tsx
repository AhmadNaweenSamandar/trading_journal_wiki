import { Suspense } from "react";

import { AiRevealText, AiSummaryPanel } from "@/components/AiSummaryEffects";
import { summarizeTrade, tradeNotesExcerpt, tradeSummaryLead } from "@/lib/trade-summary";
import type { Trade } from "@/lib/types";

function TradeSummaryPanel({
  trade,
  state,
  children,
}: {
  trade: Trade;
  state?: "idle" | "loading" | "ready";
  children: React.ReactNode;
}) {
  return (
    <AiSummaryPanel
      title="What happened in this trade?"
      description="Trade result and AI summary of your notes."
      state={state}
    >
      <p className="text-sm leading-relaxed text-slate-200">
        {tradeSummaryLead(trade)}{" "}{children}
      </p>
    </AiSummaryPanel>
  );
}

export function TradeSummary({ trade }: { trade: Trade }) {
  return (
    <Suspense
      fallback={
        <TradeSummaryPanel trade={trade} state="loading">
          <span role="status" className="text-slate-500">Summarizing your notes…</span>
        </TradeSummaryPanel>
      }
    >
      <ReviewNarrative trade={trade} />
    </Suspense>
  );
}

async function ReviewNarrative({ trade }: { trade: Trade }) {
  let summary: string | null;
  try {
    summary = await summarizeTrade(trade);
  } catch {
    return (
      <TradeSummaryPanel trade={trade}>
        <span className="text-slate-500">Recorded notes (AI summary unavailable):</span>{" "}
        {tradeNotesExcerpt(trade)}
      </TradeSummaryPanel>
    );
  }
  return (
    <TradeSummaryPanel trade={trade} state={summary ? "ready" : "idle"}>
      {summary ? <AiRevealText text={summary} /> : (
        <span className="text-slate-500">No entry reason, exit reason, or lesson was recorded.</span>
      )}
    </TradeSummaryPanel>
  );
}
