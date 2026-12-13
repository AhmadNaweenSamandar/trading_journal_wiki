import { Suspense } from "react";

import { Panel } from "@/components/ui";
import { summarizeTrade, tradeNotesExcerpt, tradeSummaryLead } from "@/lib/trade-summary";
import type { Trade } from "@/lib/types";

export function TradeSummary({ trade }: { trade: Trade }) {
  return (
    <Panel title="What happened in this trade?" description="Trade result and AI summary of your notes." className="mb-4">
      <p className="text-sm leading-relaxed text-slate-200">
        {tradeSummaryLead(trade)}{" "}
        <Suspense fallback={<span role="status" className="text-slate-500">Summarizing your notes…</span>}>
          <ReviewNarrative trade={trade} />
        </Suspense>
      </p>
    </Panel>
  );
}

async function ReviewNarrative({ trade }: { trade: Trade }) {
  let summary: string | null;
  try {
    summary = await summarizeTrade(trade);
  } catch {
    return (
      <>
        <span className="text-slate-500">Recorded notes (AI summary unavailable):</span>{" "}
        {tradeNotesExcerpt(trade)}
      </>
    );
  }
  return summary ?? <span className="text-slate-500">No entry reason, exit reason, or lesson was recorded.</span>;
}
