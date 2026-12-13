import { Panel } from "@/components/ui";

export function LessonSummary({ bullets }: { bullets: string[] }) {
  return (
    <Panel
      title="Summary"
      description="Every lesson you have written, folded into one list."
    >
      {bullets.length === 0 ? (
        <p className="text-sm text-slate-500">
          The summary will be written here as bullets.
        </p>
      ) : (
        <ul className="list-disc space-y-2 pl-5 text-sm leading-relaxed text-slate-200">
          {bullets.map((bullet) => (
            <li key={bullet}>{bullet}</li>
          ))}
        </ul>
      )}
    </Panel>
  );
}
