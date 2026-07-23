import { describe, expect, it } from "vitest";
import { connectTestClient, resultText, stubFetch } from "./helpers.js";

const sampleEntry = {
  workout_id: "w1",
  workout_title: "Push Day",
  workout_start_time: "2026-07-17T10:00:00Z",
  workout_end_time: "2026-07-17T11:00:00Z",
  exercise_template_id: "et1",
  weight_kg: 100,
  reps: 5,
  distance_meters: null,
  duration_seconds: null,
  rpe: 8,
  custom_metric: null,
  set_type: "normal",
};

describe("exercise history tools", () => {
  it("registers get-exercise-history", async () => {
    const client = await connectTestClient(stubFetch(() => undefined));
    const { tools } = await client.listTools();
    const names = tools.map((t) => t.name);
    expect(names).toContain("get-exercise-history");
  });

  it("fetches history by exercise template id", async () => {
    const client = await connectTestClient(
      stubFetch((url) =>
        url.pathname === "/v1/exercise_history/et1"
          ? { body: { exercise_history: [sampleEntry] } }
          : undefined,
      ),
    );
    const result = await client.callTool({
      name: "get-exercise-history",
      arguments: { exerciseTemplateId: "et1" },
    });
    const parsed = JSON.parse(resultText(result));
    expect(parsed.exercise_history[0]).toEqual({
      workout_id: "w1",
      workout_title: "Push Day",
      workout_start_time: "2026-07-17T10:00:00Z",
      workout_end_time: "2026-07-17T11:00:00Z",
      exercise_template_id: "et1",
      weight_kg: 100,
      reps: 5,
      rpe: 8,
      set_type: "normal",
    });
  });

  it("forwards start_date and end_date when given", async () => {
    let seenParams: URLSearchParams | undefined;
    const client = await connectTestClient(
      stubFetch((url) => {
        if (url.pathname === "/v1/exercise_history/et1") {
          seenParams = url.searchParams;
          return { body: { exercise_history: [] } };
        }
        return undefined;
      }),
    );
    await client.callTool({
      name: "get-exercise-history",
      arguments: {
        exerciseTemplateId: "et1",
        start_date: "2026-01-01T00:00:00Z",
        end_date: "2026-06-30T23:59:59Z",
      },
    });
    expect(seenParams?.get("start_date")).toBe("2026-01-01T00:00:00Z");
    expect(seenParams?.get("end_date")).toBe("2026-06-30T23:59:59Z");
  });

  it("omits start_date and end_date query params when not given", async () => {
    let seenParams: URLSearchParams | undefined;
    const client = await connectTestClient(
      stubFetch((url) => {
        if (url.pathname === "/v1/exercise_history/et1") {
          seenParams = url.searchParams;
          return { body: { exercise_history: [] } };
        }
        return undefined;
      }),
    );
    await client.callTool({
      name: "get-exercise-history",
      arguments: { exerciseTemplateId: "et1" },
    });
    expect(seenParams?.has("start_date")).toBe(false);
    expect(seenParams?.has("end_date")).toBe(false);
  });
});
