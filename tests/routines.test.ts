import { describe, expect, it } from "vitest";
import { connectTestClient, resultText, stubFetch } from "./helpers.js";

const routineArgs = {
  title: "Upper A",
  notes: "Focus on progression",
  exercises: [
    {
      exercise_template_id: "05293BCA",
      rest_seconds: 120,
      sets: [
        { type: "normal", weight_kg: 100, rep_range: { start: 6, end: 8 } },
      ],
    },
  ],
};

describe("routine tools", () => {
  it("registers all four routine tools", async () => {
    const client = await connectTestClient(stubFetch(() => undefined));
    const { tools } = await client.listTools();
    const names = tools.map((t) => t.name);
    for (const name of [
      "list-routines",
      "get-routine",
      "create-routine",
      "update-routine",
    ]) {
      expect(names).toContain(name);
    }
  });

  it("list-routines paginates the routines key", async () => {
    const client = await connectTestClient(
      stubFetch((url) =>
        url.pathname === "/v1/routines"
          ? {
              body: {
                page: 1,
                page_count: 1,
                routines: [{ id: "r1", title: "Upper A" }],
              },
            }
          : undefined,
      ),
    );
    const result = await client.callTool({
      name: "list-routines",
      arguments: {},
    });
    expect(JSON.parse(resultText(result)).items[0]?.id).toBe("r1");
  });

  it("get-routine fetches by id", async () => {
    const client = await connectTestClient(
      stubFetch((url) =>
        url.pathname === "/v1/routines/r1"
          ? { body: { id: "r1", title: "Upper A" } }
          : undefined,
      ),
    );
    const result = await client.callTool({
      name: "get-routine",
      arguments: { routineId: "r1" },
    });
    expect(JSON.parse(resultText(result)).title).toBe("Upper A");
  });

  it("create-routine POSTs the wrapped body including folder_id null default", async () => {
    let seenBody: unknown;
    const client = await connectTestClient(
      stubFetch((url, init) => {
        if (url.pathname === "/v1/routines" && init?.method === "POST") {
          seenBody = JSON.parse(String(init.body));
          return { status: 201, body: { id: "new-r", title: "Upper A" } };
        }
        return undefined;
      }),
    );
    const result = await client.callTool({
      name: "create-routine",
      arguments: routineArgs,
    });
    expect(seenBody).toEqual({ routine: { ...routineArgs, folder_id: null } });
    expect(JSON.parse(resultText(result)).id).toBe("new-r");
  });

  it("update-routine PUTs without folder_id", async () => {
    let seenPath: string | undefined;
    let seenBody: unknown;
    const client = await connectTestClient(
      stubFetch((url, init) => {
        if (init?.method === "PUT") {
          seenPath = url.pathname;
          seenBody = JSON.parse(String(init.body));
          return { body: { id: "r1", title: "Upper A" } };
        }
        return undefined;
      }),
    );
    await client.callTool({
      name: "update-routine",
      arguments: { routineId: "r1", ...routineArgs },
    });
    expect(seenPath).toBe("/v1/routines/r1");
    expect(seenBody).toEqual({ routine: routineArgs });
  });

  it("rejects rpe on routine sets (routines use rep_range instead)", async () => {
    const fetchStub = stubFetch(() => ({ body: {} }));
    const client = await connectTestClient(fetchStub);
    const bad = {
      ...routineArgs,
      exercises: [
        {
          exercise_template_id: "05293BCA",
          sets: [{ type: "normal", rpe: 8 }],
        },
      ],
    };
    const result = await client.callTool({
      name: "create-routine",
      arguments: bad,
    });
    expect(result.isError).toBe(true);
    expect(fetchStub).not.toHaveBeenCalled();
  });
});
