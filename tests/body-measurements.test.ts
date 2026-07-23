import { describe, expect, it } from "vitest";
import { connectTestClient, resultText, stubFetch } from "./helpers.js";

const measurementArgs = {
  date: "2026-07-19",
  weight_kg: 80.5,
  fat_percent: 18.5,
  waist: 80,
};

describe("body measurement tools", () => {
  it("registers all four body measurement tools", async () => {
    const client = await connectTestClient(stubFetch(() => undefined));
    const { tools } = await client.listTools();
    const names = tools.map((t) => t.name);
    for (const name of [
      "list-body-measurements",
      "get-body-measurement",
      "create-body-measurement",
      "update-body-measurement",
    ]) {
      expect(names).toContain(name);
    }
  });

  it("list-body-measurements paginates with pageSize=10", async () => {
    let seenUrl: URL | undefined;
    const client = await connectTestClient(
      stubFetch((url) => {
        if (url.pathname === "/v1/body_measurements") {
          seenUrl = url;
          return {
            body: {
              page: 1,
              page_count: 1,
              body_measurements: [{ date: "2026-07-19", weight_kg: 80.5 }],
            },
          };
        }
        return undefined;
      }),
    );
    const result = await client.callTool({
      name: "list-body-measurements",
      arguments: {},
    });
    expect(seenUrl?.searchParams.get("pageSize")).toBe("10");
    expect(JSON.parse(resultText(result)).items[0]?.date).toBe("2026-07-19");
  });

  it("get-body-measurement fetches by date", async () => {
    const client = await connectTestClient(
      stubFetch((url) =>
        url.pathname === "/v1/body_measurements/2026-07-19"
          ? { body: { date: "2026-07-19", weight_kg: 80.5 } }
          : undefined,
      ),
    );
    const result = await client.callTool({
      name: "get-body-measurement",
      arguments: { date: "2026-07-19" },
    });
    expect(JSON.parse(resultText(result)).weight_kg).toBe(80.5);
  });

  it("create-body-measurement POSTs an un-wrapped body including date", async () => {
    let seenBody: unknown;
    const client = await connectTestClient(
      stubFetch((url, init) => {
        if (
          url.pathname === "/v1/body_measurements" &&
          init?.method === "POST"
        ) {
          seenBody = JSON.parse(String(init.body));
          return { status: 200, body: { date: "2026-07-19", weight_kg: 80.5 } };
        }
        return undefined;
      }),
    );
    const result = await client.callTool({
      name: "create-body-measurement",
      arguments: measurementArgs,
    });
    expect(seenBody).toEqual(measurementArgs);
    expect(JSON.parse(resultText(result)).weight_kg).toBe(80.5);
  });

  it("update-body-measurement PUTs the fields without date in the body", async () => {
    let seenPath: string | undefined;
    let seenBody: unknown;
    const client = await connectTestClient(
      stubFetch((url, init) => {
        if (init?.method === "PUT") {
          seenPath = url.pathname;
          seenBody = JSON.parse(String(init.body));
          return { body: { date: "2026-07-19", weight_kg: 81 } };
        }
        return undefined;
      }),
    );
    const { date, ...fields } = measurementArgs;
    await client.callTool({
      name: "update-body-measurement",
      arguments: { date, ...fields },
    });
    expect(seenPath).toBe("/v1/body_measurements/2026-07-19");
    expect(seenBody).toEqual(fields);
  });

  it("surfaces a 409 on create as an isError result with the API detail", async () => {
    const client = await connectTestClient(
      stubFetch((url, init) => {
        if (
          url.pathname === "/v1/body_measurements" &&
          init?.method === "POST"
        ) {
          return {
            status: 409,
            body: { error: "A measurement for this date already exists" },
          };
        }
        return undefined;
      }),
    );
    const result = await client.callTool({
      name: "create-body-measurement",
      arguments: measurementArgs,
    });
    expect(result.isError).toBe(true);
    expect(resultText(result)).toContain(
      "A measurement for this date already exists",
    );
  });
});
