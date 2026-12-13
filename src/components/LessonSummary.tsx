import { Suspense } from "react";

import { AI_REVEAL_SPREAD_MS, AiRevealText, AiSummaryPanel } from "@/components/AiSummaryEffects";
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
      <SummaryBullets lessons={lessons} />
    </Suspense>
  );
}

async function SummaryBullets({ lessons }: { lessons: string[] }) {
  let bullets: string[];
  try {
    bullets = await summarizeLessons(lessons);
  } catch {
    return (
      <AiSummaryPanel {...heading}>
        <p className="text-sm text-slate-500">
          The summary is unavailable. Make sure Ollama is running with Gemma 3 4B installed.
        </p>
      </AiSummaryPanel>
    );
  }
  const step = AI_REVEAL_SPREAD_MS / Math.max(1, bullets.length);
  return (
    <AiSummaryPanel {...heading} state="ready">
      <ul className="list-disc space-y-2 pl-5 text-sm leading-relaxed text-slate-200">
        {bullets.map((bullet, index) => (
          <li key={index}>
            <AiRevealText text={bullet} startMs={index * step} spreadMs={step} />
          </li>
        ))}
      </ul>
    </AiSummaryPanel>
  );
}
