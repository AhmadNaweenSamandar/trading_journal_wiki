import { describe, expect, it } from "vitest";

import { MAX_SCREENSHOT_BYTES } from "./screenshots";
import { uploadImage } from "./upload";

describe("uploadImage", () => {
  it("rejects a file over 8 MB before reading it", async () => {
    const blob = new Blob([new Uint8Array(MAX_SCREENSHOT_BYTES + 1)]);
    await expect(uploadImage(blob)).rejects.toThrow(/8 MB/);
  });
});
