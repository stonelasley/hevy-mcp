import { describe, expect, it } from "vitest";
import { connectTestClient, resultText, stubFetch } from "./helpers.js";

const createArgs = {
  title: "Bench Press",
  exercise_type: "weight_reps",
  equipment_category: "barbell",
  muscle_group: "chest",
  other_muscles: ["triceps", "shoulders"],
};

describe("exercise template tools", () => {
  it("registers all three exercise template tools", async () => {
    const client = await connectTestClient(stubFetch(() => undefined));
    const { tools } = await client.listTools();
    const names = tools.map((t) => t.name);
    for (const name of [
      "list-exercise-templates",
      "get-exercise-template",
      "create-exercise-template",
    ]) {
      expect(names).toContain(name);
    }
  });

  it("list-exercise-templates paginates the exercise_templates key with pageSize=10", async () => {
    let seenUrl: URL | undefined;
    const client = await connectTestClient(
      stubFetch((url) => {
        if (url.pathname === "/v1/exercise_templates") {
          seenUrl = url;
          return {
            body: {
              page: 1,
              page_count: 1,
              exercise_templates: [{ id: "et1", title: "Bench Press" }],
            },
          };
        }
        return undefined;
      }),
    );
    const result = await client.callTool({
      name: "list-exercise-templates",
      arguments: {},
    });
    expect(JSON.parse(resultText(result)).items[0]?.id).toBe("et1");
    expect(seenUrl?.searchParams.get("pageSize")).toBe("10");
  });

  it("get-exercise-template fetches by id", async () => {
    const client = await connectTestClient(
      stubFetch((url) =>
        url.pathname === "/v1/exercise_templates/et1"
          ? { body: { id: "et1", title: "Bench Press" } }
          : undefined,
      ),
    );
    const result = await client.callTool({
      name: "get-exercise-template",
      arguments: { exerciseTemplateId: "et1" },
    });
    expect(JSON.parse(resultText(result)).title).toBe("Bench Press");
  });

  it("create-exercise-template POSTs the wrapped exercise body", async () => {
    let seenBody: unknown;
    const client = await connectTestClient(
      stubFetch((url, init) => {
        if (
          url.pathname === "/v1/exercise_templates" &&
          init?.method === "POST"
        ) {
          seenBody = JSON.parse(String(init.body));
          return { status: 201, body: { id: 123 } };
        }
        return undefined;
      }),
    );
    const result = await client.callTool({
      name: "create-exercise-template",
      arguments: createArgs,
    });
    expect(seenBody).toEqual({ exercise: createArgs });
    expect(JSON.parse(resultText(result)).id).toBe(123);
  });

  it("rejects an invalid exercise_type enum with no HTTP call", async () => {
    const fetchStub = stubFetch(() => ({ body: {} }));
    const client = await connectTestClient(fetchStub);
    const result = await client.callTool({
      name: "create-exercise-template",
      arguments: { ...createArgs, exercise_type: "not_a_real_type" },
    });
    expect(result.isError).toBe(true);
    expect(fetchStub).not.toHaveBeenCalled();
  });

  it("rejects an invalid equipment_category enum with no HTTP call", async () => {
    const fetchStub = stubFetch(() => ({ body: {} }));
    const client = await connectTestClient(fetchStub);
    const result = await client.callTool({
      name: "create-exercise-template",
      arguments: { ...createArgs, equipment_category: "not_a_real_category" },
    });
    expect(result.isError).toBe(true);
    expect(fetchStub).not.toHaveBeenCalled();
  });

  it("rejects an invalid muscle_group enum with no HTTP call", async () => {
    const fetchStub = stubFetch(() => ({ body: {} }));
    const client = await connectTestClient(fetchStub);
    const result = await client.callTool({
      name: "create-exercise-template",
      arguments: { ...createArgs, muscle_group: "not_a_real_muscle" },
    });
    expect(result.isError).toBe(true);
    expect(fetchStub).not.toHaveBeenCalled();
  });
});
