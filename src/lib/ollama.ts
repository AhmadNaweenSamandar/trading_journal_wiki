export const GEMMA_MODEL = "gemma3:4b";

export class OllamaOutputError extends Error {}

/** Send journal text only to the local Ollama server, and never follow a redirect. */
async function chatWithGemma(
  instructions: string,
  source: string,
  maxTokens: number,
  schema?: object,
) {
  let response: Response;
  try {
    response = await fetch("http://127.0.0.1:11434/api/chat", {
      method: "POST",
      cache: "no-store",
      redirect: "error",
      headers: { "Content-Type": "application/json" },
      signal: AbortSignal.timeout(120_000),
      body: JSON.stringify({
        model: GEMMA_MODEL,
        stream: false,
        format: schema,
        keep_alive: "5m",
        options: { num_ctx: 8192, num_predict: maxTokens, temperature: 0 },
        messages: [
          { role: "system", content: instructions },
          { role: "user", content: source },
        ],
      }),
    });
  } catch {
    throw new Error("Could not reach Gemma through Ollama on this machine.");
  }
  if (!response.ok) {
    throw new Error(response.status === 404 ? "Gemma 3 4B is not installed." : "Ollama could not generate a summary.");
  }
  const result = await response.json().catch(() => null) as {
    message?: { content?: string };
    done_reason?: string;
  } | null;
  return {
    text: typeof result?.message?.content === "string" ? result.message.content : "",
    truncated: result?.done_reason === "length",
  };
}

export async function askGemmaJson(
  instructions: string, source: string, schema: object, maxTokens: number,
): Promise<unknown> {
  const { text, truncated } = await chatWithGemma(instructions, source, maxTokens, schema);
  try {
    // The token limit can be hit after a complete object if the model keeps
    // adding whitespace. Accept a complete object; never display partial JSON.
    return JSON.parse(text);
  } catch {
    throw new OllamaOutputError(
      truncated ? "Gemma returned an incomplete summary." : "Gemma returned invalid JSON.",
    );
  }
}

export async function askGemmaText(instructions: string, source: string, maxTokens: number): Promise<string> {
  const { text, truncated } = await chatWithGemma(instructions, source, maxTokens);
  if (truncated || !text.trim()) throw new OllamaOutputError("Gemma returned an incomplete summary.");
  return text;
}
