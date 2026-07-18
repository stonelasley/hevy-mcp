import { describe, expect, it } from "vitest";
import { connectTestClient, resultText, stubFetch } from "./helpers.js";

const sampleWorkout = {
  id: "w1",
  title: "Push Day",
  routine_id: null,
  start_time: "2026-07-17T10:00:00Z",
  end_time: "2026-07-17T11:00:00Z",
  exercises: [],
};

describe("workout read tools", () => {
  it("registers all four read tools", async () => {
    const client = await connectTestClient(stubFetch(() => undefined));
    const { tools } = await client.listTools();
    const names = tools.map((t) => t.name);
    for (const name of [
      "list-workouts",
      "get-workout",
      "get-workout-count",
      "get-workout-events",
    ]) {
      expect(names).toContain(name);
    }
  });

  it("list-workouts paginates and returns trimmed items", async () => {
    const urls: URL[] = [];
    const client = await connectTestClient(
      stubFetch((url) => {
        urls.push(url);
        if (url.pathname === "/v1/workouts") {
          return {
            body: { page: 1, page_count: 1, workouts: [sampleWorkout] },
          };
        }
        return undefined;
      }),
    );
    const result = await client.callTool({
      name: "list-workouts",
      arguments: { limit: 25 },
    });
    const parsed = JSON.parse(resultText(result));
    expect(parsed.items[0]).toEqual({
      id: "w1",
      title: "Push Day",
      start_time: "2026-07-17T10:00:00Z",
      end_time: "2026-07-17T11:00:00Z",
      exercises: [],
    });
    expect(parsed.has_more).toBe(false);
    expect(urls[0]?.searchParams.get("pageSize")).toBe("10");
  });

  it("list-workouts defaults limit to 10", async () => {
    const client = await connectTestClient(
      stubFetch((url) =>
        url.pathname === "/v1/workouts"
          ? { body: { page: 1, page_count: 1, workouts: [] } }
          : undefined,
      ),
    );
    const result = await client.callTool({
      name: "list-workouts",
      arguments: {},
    });
    expect(JSON.parse(resultText(result)).items).toEqual([]);
  });

  it("get-workout fetches by id", async () => {
    const client = await connectTestClient(
      stubFetch((url) =>
        url.pathname === "/v1/workouts/w1"
          ? { body: sampleWorkout }
          : undefined,
      ),
    );
    const result = await client.callTool({
      name: "get-workout",
      arguments: { workoutId: "w1" },
    });
    expect(JSON.parse(resultText(result)).id).toBe("w1");
  });

  it("get-workout-count returns the count object", async () => {
    const client = await connectTestClient(
      stubFetch((url) =>
        url.pathname === "/v1/workouts/count"
          ? { body: { workout_count: 342 } }
          : undefined,
      ),
    );
    const result = await client.callTool({
      name: "get-workout-count",
      arguments: {},
    });
    expect(JSON.parse(resultText(result))).toEqual({ workout_count: 342 });
  });

  it("get-workout-events forwards since and paginates events", async () => {
    let seenSince: string | null = null;
    const client = await connectTestClient(
      stubFetch((url) => {
        if (url.pathname === "/v1/workouts/events") {
          seenSince = url.searchParams.get("since");
          return {
            body: {
              page: 1,
              page_count: 1,
              events: [
                {
                  type: "deleted",
                  id: "w9",
                  deleted_at: "2026-07-01T00:00:00Z",
                },
              ],
            },
          };
        }
        return undefined;
      }),
    );
    const result = await client.callTool({
      name: "get-workout-events",
      arguments: { since: "2026-06-01T00:00:00Z" },
    });
    expect(seenSince).toBe("2026-06-01T00:00:00Z");
    expect(JSON.parse(resultText(result)).items[0]?.type).toBe("deleted");
  });
});
