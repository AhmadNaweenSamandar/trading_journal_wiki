import { Suspense } from "react";

import { AiRevealText, AiSummaryPanel } from "@/components/AiSummaryEffects";
import { summarizeLessons } from "@/lib/lesson-summary";

const heading = {
  title: "AI summary",
  description: "One summary of all your recorded lessons.",
};

export function LessonSummary({ lessons }: { lessons: string[] }) {
  if (lessons.length === 0) {
    return (
      <AiSummaryPanel {...heading}>
        <p className="text-sm text-slate-500">No lessons to summarize yet.</p>
      </AiSummaryPanel>
    );
  }

  return (
    <Suspense
      fallback={
        <AiSummaryPanel {...heading} state="loading">
          <p role="status" className="text-sm text-slate-500">Summarizing your lessons…</p>
        </AiSummaryPanel>
      }
    >
      <SummaryParagraph lessons={lessons} />
    </Suspense>
  );
}

async function SummaryParagraph({ lessons }: { lessons: string[] }) {
  let paragraph: string | null;
  try {
    paragraph = await summarizeLessons(lessons);
  } catch {
    return (
      <AiSummaryPanel {...heading}>
        <p className="text-sm text-slate-500">
          The summary is unavailable. Make sure Ollama is running with Gemma 3 4B installed.
        </p>
      </AiSummaryPanel>
    );
  }
  return (
    <AiSummaryPanel {...heading} state={paragraph ? "ready" : "idle"}>
      {paragraph ? (
        <p className="text-sm leading-relaxed text-slate-200">
          <AiRevealText text={paragraph} />
        </p>
      ) : (
        <p className="text-sm text-slate-500">No lessons to summarize yet.</p>
      )}
    </AiSummaryPanel>
  );
}
