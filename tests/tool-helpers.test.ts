import { describe, expect, it } from "vitest";
import { respond } from "../src/tool-helpers.js";

describe("respond", () => {
  it("returns trimmed JSON text on success", async () => {
    const result = await respond(async () => ({ id: "w1", description: null }));
    expect(result.isError).toBeUndefined();
    expect(result.content).toEqual([{ type: "text", text: '{"id":"w1"}' }]);
  });

  it("returns an error result when the function throws", async () => {
    const result = await respond(async () => {
      throw new Error("Invalid or missing HEVY_API_KEY");
    });
    expect(result.isError).toBe(true);
    expect(result.content[0]?.text).toBe("Invalid or missing HEVY_API_KEY");
  });
});
