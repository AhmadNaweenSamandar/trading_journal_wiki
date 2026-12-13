export const DEFAULT_OLLAMA_MODEL = "qwen2.5:7b";

export class OllamaError extends Error {
  readonly status: number;

  constructor(message: string, status: number) {
    super(message);
    this.name = "OllamaError";
    this.status = status;
  }
}

export interface ChatMessage {
  role: "system" | "user" | "assistant";
  content: string;
}

/**
 * Talks only to a model on this machine. A remote host would send the week's
 * notes off the computer, which this journal does not do.
 */
export function ollamaOrigin(): string {
  const raw = process.env.OLLAMA_HOST ?? "http://127.0.0.1:11434";
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new OllamaError("OLLAMA_HOST is not a valid URL.", 500);
  }
  if (url.hostname !== "127.0.0.1" && url.hostname !== "localhost" && url.hostname !== "::1") {
    throw new OllamaError("OLLAMA_HOST must stay on this machine.", 500);
  }
  return url.origin;
}

export function ollamaModel(): string {
  const model = (process.env.OLLAMA_MODEL ?? DEFAULT_OLLAMA_MODEL).trim();
  if (!/^[a-zA-Z0-9_.:-]{1,80}$/.test(model)) {
    throw new OllamaError("OLLAMA_MODEL must be an Ollama model tag.", 500);
  }
  return model;
}

/** Streams assistant text. Ollama's own JSON framing stays on the server. */
export async function streamOllama(
  messages: ChatMessage[],
  maxTokens: number,
): Promise<ReadableStream<Uint8Array>> {
  const model = ollamaModel();
  const origin = ollamaOrigin();
  let response: Response;
  try {
    response = await fetch(`${origin}/api/chat`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        model,
        messages,
        stream: true,
        keep_alive: "10m",
        options: { temperature: 0.2, num_predict: maxTokens },
      }),
      signal: AbortSignal.timeout(180_000),
    });
  } catch {
    throw new OllamaError(
      `Ollama is not running on this machine. Start it, then run: ollama pull ${model}`,
      503,
    );
  }

  if (!response.ok || !response.body) {
    const detail = (await response.text().catch(() => "")).slice(0, 300);
    if (response.status === 404) {
      throw new OllamaError(
        `The model "${model}" is not installed. Run: ollama pull ${model}`,
        503,
      );
    }
    throw new OllamaError(detail || `Ollama returned ${response.status}.`, 502);
  }

  return decodeOllamaStream(response.body);
}

function decodeOllamaStream(body: ReadableStream<Uint8Array>): ReadableStream<Uint8Array> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  const encoder = new TextEncoder();
  let buffer = "";

  return new ReadableStream({
    async pull(controller) {
      const { done, value } = await reader.read();
      if (done) {
        controller.close();
        return;
      }
      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split("\n");
      buffer = lines.pop() ?? "";
      for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed) continue;
        let parsed: { message?: { content?: string }; error?: string };
        try {
          parsed = JSON.parse(trimmed) as { message?: { content?: string }; error?: string };
        } catch {
          continue;
        }
        if (parsed.error) {
          controller.error(new Error(parsed.error));
          return;
        }
        if (parsed.message?.content) controller.enqueue(encoder.encode(parsed.message.content));
      }
    },
    cancel() {
      return reader.cancel();
    },
  });
}
