import { describe, expect, it } from "vitest";
import { connectTestClient, resultText, stubFetch } from "./helpers.js";

describe("routine folder tools", () => {
  it("registers all three routine folder tools", async () => {
    const client = await connectTestClient(stubFetch(() => undefined));
    const { tools } = await client.listTools();
    const names = tools.map((t) => t.name);
    for (const name of [
      "list-routine-folders",
      "get-routine-folder",
      "create-routine-folder",
    ]) {
      expect(names).toContain(name);
    }
  });

  it("list-routine-folders paginates the routine_folders key with pageSize=10", async () => {
    let seenPageSize: string | null = null;
    const client = await connectTestClient(
      stubFetch((url) => {
        if (url.pathname === "/v1/routine_folders") {
          seenPageSize = url.searchParams.get("pageSize");
          return {
            body: {
              page: 1,
              page_count: 1,
              routine_folders: [{ id: 1, title: "Push/Pull/Legs" }],
            },
          };
        }
        return undefined;
      }),
    );
    const result = await client.callTool({
      name: "list-routine-folders",
      arguments: {},
    });
    expect(seenPageSize).toBe("10");
    expect(JSON.parse(resultText(result)).items[0]?.id).toBe(1);
  });

  it("get-routine-folder fetches by numeric id", async () => {
    let seenPath: string | undefined;
    const client = await connectTestClient(
      stubFetch((url) => {
        seenPath = url.pathname;
        if (url.pathname === "/v1/routine_folders/42") {
          return { body: { id: 42, title: "Push/Pull/Legs" } };
        }
        return undefined;
      }),
    );
    const result = await client.callTool({
      name: "get-routine-folder",
      arguments: { folderId: 42 },
    });
    expect(seenPath).toBe("/v1/routine_folders/42");
    expect(JSON.parse(resultText(result)).title).toBe("Push/Pull/Legs");
  });

  it("create-routine-folder POSTs the wrapped body with title", async () => {
    let seenBody: unknown;
    const client = await connectTestClient(
      stubFetch((url, init) => {
        if (url.pathname === "/v1/routine_folders" && init?.method === "POST") {
          seenBody = JSON.parse(String(init.body));
          return { status: 201, body: { id: 1, title: "Push/Pull/Legs" } };
        }
        return undefined;
      }),
    );
    const result = await client.callTool({
      name: "create-routine-folder",
      arguments: { title: "Push/Pull/Legs" },
    });
    expect(seenBody).toEqual({ routine_folder: { title: "Push/Pull/Legs" } });
    expect(JSON.parse(resultText(result)).id).toBe(1);
  });
});
