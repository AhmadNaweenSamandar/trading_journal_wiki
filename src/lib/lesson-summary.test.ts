import { createHash } from "node:crypto";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { summarizeLessons } from "./lesson-summary";

let dir: string;

beforeEach(async () => {
  dir = await mkdtemp(path.join(tmpdir(), "lesson-summary-"));
  vi.stubEnv("JOURNAL_DATA_DIR", dir);
});

afterEach(async () => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  await rm(dir, { recursive: true, force: true });
});

function reply(bullets: string[]) {
  return Response.json({ message: { content: JSON.stringify({ bullets }) } });
}

function paragraphReply(text: string) {
  return Response.json({ done_reason: "stop", message: { content: text } });
}

function mockModel() {
  const fetcher = vi.fn(async (_url: string, init: RequestInit) => {
    const request = JSON.parse(String(init.body));
    const source = JSON.parse(request.messages[1].content);
    return request.format
      ? reply([typeof source === "string" ? `Extracted: ${source}` : "Combined takeaways"])
      : paragraphReply("The lessons emphasize waiting for confirmation.");
  });
  vi.stubGlobal("fetch", fetcher);
  return fetcher;
}

function sources(fetcher: ReturnType<typeof mockModel>) {
  return fetcher.mock.calls.map(([, init]) => JSON.parse(JSON.parse(String(init.body)).messages[1].content));
}

describe("summarizeLessons", () => {
  it("does not start Ollama for blank lessons", async () => {
    const fetcher = mockModel();
    expect(await summarizeLessons(["", "  "])).toBeNull();
    expect(fetcher).not.toHaveBeenCalled();
  });

  it("reads each lesson separately, folds at most five groups, and returns one final paragraph", async () => {
    const fetcher = mockModel();
    const lessons = Array.from({ length: 11 }, (_, i) => `Lesson ${i + 1}`);
    expect(await summarizeLessons(lessons)).toBe("The lessons emphasize waiting for confirmation.");
    const inputs = sources(fetcher);
    expect(inputs.slice(0, 11)).toEqual(lessons);
    expect(inputs.slice(11).map((batch) => batch.length)).toEqual([5, 5, 3]);
    expect(fetcher.mock.calls.every(([url]) => url === "http://127.0.0.1:11434/api/chat")).toBe(true);
    expect(JSON.parse(String(fetcher.mock.calls[0][1].body)).model).toBe("gemma3:4b");
    const finalRequest = JSON.parse(String(fetcher.mock.calls.at(-1)?.[1].body));
    expect(finalRequest.format).toBeUndefined();
    expect(finalRequest.messages[0].content).toContain("one cohesive plain-text paragraph");
  });

  it("shares simultaneous requests and only extracts new or edited lessons", async () => {
    const fetcher = mockModel();
    const lessons = ["First", "Second"];
    await Promise.all([summarizeLessons(lessons), summarizeLessons(lessons)]);
    expect(fetcher).toHaveBeenCalledTimes(3);

    await summarizeLessons(lessons);
    expect(fetcher).toHaveBeenCalledTimes(3);

    fetcher.mockClear();
    await summarizeLessons(["Second", "Third"]);
    expect(sources(fetcher)).toEqual(["Third", [["Extracted: Second"], ["Extracted: Third"]]]);
  });

  it("does not publish an incomplete result and reuses finished extractions on retry", async () => {
    const fetcher = mockModel();
    fetcher.mockResolvedValueOnce(reply(["First takeaway"]));
    fetcher.mockResolvedValueOnce(new Response(null, { status: 503 }));
    await expect(summarizeLessons(["First", "Second"])).rejects.toThrow("Ollama");

    fetcher.mockClear();
    await expect(summarizeLessons(["First", "Second"])).resolves.toBe("The lessons emphasize waiting for confirmation.");
    expect(sources(fetcher)).toEqual(["Second", [["First takeaway"], ["Extracted: Second"]]]);
  });

  it("reuses takeaways from an old bullet cache and replaces its final output", async () => {
    const fetcher = mockModel();
    const lessons = ["First"];
    const hash = (value: string) => createHash("sha256").update(value).digest("hex");
    await writeFile(path.join(dir, "lesson-summary.json"), JSON.stringify({
      version: "gemma3:4b:1",
      notes: { [hash("First")]: ["Existing takeaway"] },
      summary: { key: hash(JSON.stringify(lessons)), bullets: ["Old bullet summary"] },
    }));

    await expect(summarizeLessons(lessons)).resolves.toBe("The lessons emphasize waiting for confirmation.");
    expect(sources(fetcher)).toEqual([[["Existing takeaway"]]]);
    await summarizeLessons(lessons);
    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  it("retries a bullet reply and renders wrapped prose as one paragraph", async () => {
    const fetcher = mockModel();
    fetcher
      .mockResolvedValueOnce(reply(["Existing takeaway"]))
      .mockResolvedValueOnce(paragraphReply("- Unwanted list"))
      .mockResolvedValueOnce(paragraphReply("Wait for confirmation.\nKeep risk on plan."));
    await expect(summarizeLessons(["First"])).resolves.toBe("Wait for confirmation. Keep risk on plan.");
    expect(fetcher).toHaveBeenCalledTimes(3);
  });
});
