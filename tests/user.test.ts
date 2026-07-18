import { describe, expect, it } from "vitest";
import { connectTestClient, resultText, stubFetch } from "./helpers.js";

describe("get-user-info", () => {
  it("is listed and returns trimmed user info", async () => {
    const client = await connectTestClient(
      stubFetch((url) => {
        if (url.pathname === "/v1/user/info") {
          return { body: { data: { id: "u1", name: "Stone", url: null } } };
        }
        return undefined;
      }),
    );
    const { tools } = await client.listTools();
    expect(tools.map((t) => t.name)).toContain("get-user-info");

    const result = await client.callTool({
      name: "get-user-info",
      arguments: {},
    });
    expect(JSON.parse(resultText(result))).toEqual({
      data: { id: "u1", name: "Stone" },
    });
  });

  it("surfaces API errors as tool errors", async () => {
    const client = await connectTestClient(
      stubFetch(() => ({ status: 401, body: {} })),
    );
    const result = await client.callTool({
      name: "get-user-info",
      arguments: {},
    });
    expect(result.isError).toBe(true);
    expect(resultText(result)).toMatch(/HEVY_API_KEY/);
  });
});
