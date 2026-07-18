import { describe, expect, it } from "vitest";
import { loadConfig } from "../src/config.js";

describe("loadConfig", () => {
  it("returns the api key when HEVY_API_KEY is set", () => {
    expect(loadConfig({ HEVY_API_KEY: "abc-123" })).toEqual({
      apiKey: "abc-123",
    });
  });

  it("throws with setup instructions when HEVY_API_KEY is missing", () => {
    expect(() => loadConfig({})).toThrow(/HEVY_API_KEY/);
    expect(() => loadConfig({})).toThrow(/hevy\.com/);
  });

  it("throws when HEVY_API_KEY is empty", () => {
    expect(() => loadConfig({ HEVY_API_KEY: "" })).toThrow(/HEVY_API_KEY/);
  });
});
