import { Suspense } from "react";

import { Panel } from "@/components/ui";
import { summarizeLessons } from "@/lib/lesson-summary";

export function LessonSummary({ lessons }: { lessons: string[] }) {
  return (
    <Panel
      title="AI summary"
      description="One summary of all your recorded lessons."
      className="mb-4"
    >
      {lessons.length === 0 ? (
        <p className="text-sm text-slate-500">No lessons to summarize yet.</p>
      ) : (
        <Suspense fallback={<p role="status" className="text-sm text-slate-500">Summarizing your lessons…</p>}>
          <SummaryBullets lessons={lessons} />
        </Suspense>
      )}
    </Panel>
  );
}

async function SummaryBullets({ lessons }: { lessons: string[] }) {
  let bullets: string[];
  try {
    bullets = await summarizeLessons(lessons);
  } catch {
    return (
      <p className="text-sm text-slate-500">
        The summary is unavailable. Make sure Ollama is running with Gemma 3 4B installed.
      </p>
    );
  }
  return (
    <ul className="list-disc space-y-2 pl-5 text-sm leading-relaxed text-slate-200">
      {bullets.map((bullet, index) => <li key={index}>{bullet}</li>)}
    </ul>
  );
}
