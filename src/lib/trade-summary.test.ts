import { afterEach, describe, expect, it, vi } from "vitest";

import { trade } from "../test/trade";
import { summarizeTrade, tradeNotesExcerpt, tradeSummaryLead } from "./trade-summary";

afterEach(() => vi.unstubAllGlobals());

function reply(paragraph: string) {
  return Response.json({ done_reason: "stop", message: { content: paragraph } });
}

describe("trade summary", () => {
  it("uses journal math for a short's net result after fees", () => {
    const result = tradeSummaryLead(trade({
      direction: "short", quantity: 2, entryPrice: 100, exitPrice: 95, tradingFee: 3,
    }));
    expect(result).toBe("We entered short on BTC at 100 and exited at 95, with a net P&L of $7.00 after fees.");
  });

  it("skips Gemma when the trade has only mechanics", async () => {
    const fetcher = vi.fn();
    vi.stubGlobal("fetch", fetcher);
    await expect(summarizeTrade(trade({ lesson: " " }))).resolves.toBeNull();
    expect(fetcher).not.toHaveBeenCalled();
  });

  it("sends the three notes and exact mechanics for one trade to local Gemma", async () => {
    const fetcher = vi.fn(async (_url: string, _init: RequestInit) =>
      reply("We entered before confirmation.\nWe learned to wait for the close."),
    );
    vi.stubGlobal("fetch", fetcher);
    const entry = trade({
      tradeReason: "Entered on a break", exitReason: "Hit the stop",
      lesson: "Wait for the close", exitPrice: 98, tradingFee: 1, outcome: "loss",
      screenshots: { exit1m: "/api/screenshots/private.png", exit15m: "" },
    });

    await expect(summarizeTrade(entry)).resolves.toBe("We entered before confirmation. We learned to wait for the close.");
    const [url, options] = fetcher.mock.calls[0];
    expect(url).toBe("http://127.0.0.1:11434/api/chat");
    const request = JSON.parse(String(options.body));
    expect(request.model).toBe("gemma3:4b");
    expect(request.messages[0].content).toContain("A loss is not evidence");
    expect(JSON.parse(request.messages[1].content)).toMatchObject({
      notes: { entryReason: "Entered on a break", exitReason: "Hit the stop", lesson: "Wait for the close" },
      mechanics: { entryPrice: 100, exitPrice: 98, fee: 1, recordedOutcome: "loss", netPnl: "-$3.00", holdMinutes: 60 },
    });
    expect(options.body).not.toContain("private.png");
  });

  it("shares pending reviews and regenerates after a note or mechanical edit", async () => {
    const fetcher = vi.fn().mockImplementation(() => reply("We followed the plan."));
    vi.stubGlobal("fetch", fetcher);
    const entry = trade({ lesson: "Patience on retests" });
    await Promise.all([summarizeTrade(entry), summarizeTrade(entry)]);
    await summarizeTrade(entry);
    expect(fetcher).toHaveBeenCalledTimes(1);
    await summarizeTrade({ ...entry, lesson: "Wait for the retest to close" });
    await summarizeTrade({ ...entry, tradingFee: 2 });
    expect(fetcher).toHaveBeenCalledTimes(3);
  });

  it("does not cache a failed response", async () => {
    const fetcher = vi.fn()
      .mockResolvedValueOnce(Response.json({ done_reason: "length" }))
      .mockResolvedValueOnce(Response.json({ done_reason: "length" }))
      .mockResolvedValueOnce(reply("We took a late entry."));
    vi.stubGlobal("fetch", fetcher);
    const entry = trade({ tradeReason: "Entered late" });
    await expect(summarizeTrade(entry)).rejects.toThrow("incomplete");
    await expect(summarizeTrade(entry)).resolves.toBe("We took a late entry.");
  });

  it("retries a truncated response as a shorter plain-text paragraph", async () => {
    const fetcher = vi.fn()
      .mockResolvedValueOnce(Response.json({
        done_reason: "length", message: { content: "We entered before" },
      }))
      .mockResolvedValueOnce(reply("We entered before confirmation and stopped out. We learned to wait."));
    vi.stubGlobal("fetch", fetcher);

    await expect(summarizeTrade(trade({ tradeReason: "Premature entry", exitReason: "Stopped out" })))
      .resolves.toBe("We entered before confirmation and stopped out. We learned to wait.");
    const requests = fetcher.mock.calls.map(([, options]) => JSON.parse(options.body));
    expect(requests[0].format).toBeUndefined();
    expect(requests[1].format).toBeUndefined();
    expect(requests[1].messages[0].content).toContain("at most 90 words");
    expect(requests[1].messages[1].content).toBe(requests[0].messages[1].content);
  });

  it("retries if Gemma writes a list instead of a paragraph", async () => {
    const fetcher = vi.fn()
      .mockResolvedValueOnce(reply("- We waited for confirmation."))
      .mockResolvedValueOnce(reply("We waited for confirmation."));
    vi.stubGlobal("fetch", fetcher);
    await expect(summarizeTrade(trade({ lesson: "Wait for confirmation on a breakout" })))
      .resolves.toBe("We waited for confirmation.");
    expect(fetcher).toHaveBeenCalledTimes(2);
  });

  it("does not retry a connection error and can show recorded notes instead", async () => {
    const fetcher = vi.fn().mockRejectedValue(new Error("Connection refused"));
    vi.stubGlobal("fetch", fetcher);
    const entry = trade({ tradeReason: " Waited for the break ", exitReason: "Hit target", lesson: "Follow the plan" });
    await expect(summarizeTrade(entry)).rejects.toThrow("Could not reach Gemma");
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(tradeNotesExcerpt(entry)).toBe("Entry note: “Waited for the break” Exit note: “Hit target” Lesson: “Follow the plan”");
  });
});
