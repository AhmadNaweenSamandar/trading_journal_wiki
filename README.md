# Trading Journal Wiki — Second 5000 Attempt

Fresh copy of the journal with all data reset.

- Dev server: `npm run dev` → http://localhost:3211
- First attempt (previous data): `../trading-journal-wiki-first-5000-attempt` on port 3210

## Local lesson summaries

Keep the Ollama app running with `gemma3:4b` installed (`ollama pull gemma3:4b`).
Opening **Lessons** automatically summarizes the recorded lesson fields using
Ollama on `127.0.0.1:11434`. The first run reads each lesson separately; it can
take a while, but the original lessons remain visible. Only the finished bullet
list is shown. The local cache (`data/lesson-summary.json` by default) lets the
app reuse takeaways for unchanged lessons after edits, additions, or deletions.

Each trade detail page also combines its recorded mechanics with a short Gemma
review of the entry reason, exit reason, and lesson. The exact net P&L comes
from the journal and remains visible even when Ollama is unavailable.
