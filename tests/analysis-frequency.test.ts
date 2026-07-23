import { describe, expect, it } from "vitest";
import { connectTestClient, resultText, stubFetch } from "./helpers.js";

// Four workouts spanning two ISO weeks (2026-W23, 2026-W24):
//  - w1 (2026-06-01T08:00:00Z, Monday, 2026-W23): chest working set (100kg x5); back exercise
//    with ONLY a warmup set (40kg x12 -> excluded, so back never counts); unknown-template
//    working set (50kg x10).
//  - w2 (2026-06-01T18:00:00Z, Monday, 2026-W23, SAME DAY as w1): a second chest working set
//    (105kg x5) -> tests that a muscle trained twice in one day still counts as ONE day, and
//    that w1+w2 count as two DISTINCT sessions in the same week.
//  - w3 (2026-06-03T09:00:00Z, Wednesday, 2026-W23): legs working set (80kg x8).
//  - w4 (2026-06-10T09:00:00Z, Wednesday, 2026-W24): chest working set (110kg x5) -> chest's
//    SECOND distinct training day (2026-06-01 and 2026-06-10), one week later.
//
// Expected with weeks=8 (default):
//  - 4 distinct workouts total -> weekly_sessions_avg = 4/8 = 0.5
//  - per_week: 2026-W23 has 3 sessions (w1,w2,w3), 2026-W24 has 1 (w4)
//  - chest: hit on 2 distinct days (2026-06-01, 2026-06-10) -> avg_days_per_week = round1(2/8) = 0.3
//  - legs: hit on 1 distinct day (2026-06-03) -> avg_days_per_week = round1(1/8) = 0.1
//  - unknown: hit on 1 distinct day (2026-06-01) -> avg_days_per_week = round1(1/8) = 0.1
//  - back: never appears (only a warmup set was ever logged for it)
const workoutsPage1 = {
  page: 1,
  page_count: 1,
  workouts: [
    {
      id: "w4",
      start_time: "2026-06-10T09:00:00Z",
      exercises: [
        {
          exercise_template_id: "et-chest",
          sets: [{ type: "normal", weight_kg: 110, reps: 5 }],
        },
      ],
    },
    {
      id: "w3",
      start_time: "2026-06-03T09:00:00Z",
      exercises: [
        {
          exercise_template_id: "et-legs",
          sets: [{ type: "normal", weight_kg: 80, reps: 8 }],
        },
      ],
    },
    {
      id: "w2",
      start_time: "2026-06-01T18:00:00Z",
      exercises: [
        {
          exercise_template_id: "et-chest",
          sets: [{ type: "normal", weight_kg: 105, reps: 5 }],
        },
      ],
    },
    {
      id: "w1",
      start_time: "2026-06-01T08:00:00Z",
      exercises: [
        {
          exercise_template_id: "et-chest",
          sets: [{ type: "normal", weight_kg: 100, reps: 5 }],
        },
        {
          exercise_template_id: "et-back",
          sets: [{ type: "warmup", weight_kg: 40, reps: 12 }],
        },
        {
          exercise_template_id: "et-unknown",
          sets: [{ type: "normal", weight_kg: 50, reps: 10 }],
        },
      ],
    },
  ],
};

function stubFrequency() {
  const templateCalls: string[] = [];
  const fetchFn = stubFetch((url) => {
    if (url.pathname === "/v1/workouts") {
      return { body: workoutsPage1 };
    }
    if (url.pathname === "/v1/exercise_templates/et-chest") {
      templateCalls.push(url.pathname);
      return { body: { id: "et-chest", primary_muscle_group: "chest" } };
    }
    if (url.pathname === "/v1/exercise_templates/et-back") {
      templateCalls.push(url.pathname);
      return { body: { id: "et-back", primary_muscle_group: "back" } };
    }
    if (url.pathname === "/v1/exercise_templates/et-legs") {
      templateCalls.push(url.pathname);
      return { body: { id: "et-legs", primary_muscle_group: "legs" } };
    }
    if (url.pathname === "/v1/exercise_templates/et-unknown") {
      templateCalls.push(url.pathname);
      return { status: 404, body: { error: "not found" } };
    }
    return undefined;
  });
  return { fetchFn, templateCalls };
}

describe("get-training-frequency", () => {
  it("is registered", async () => {
    const client = await connectTestClient(stubFetch(() => undefined));
    const { tools } = await client.listTools();
    expect(tools.map((t) => t.name)).toContain("get-training-frequency");
  });

  it("counts distinct sessions per ISO week", async () => {
    const { fetchFn } = stubFrequency();
    const client = await connectTestClient(fetchFn);
    const result = await client.callTool({
      name: "get-training-frequency",
      arguments: { weeks: 8 },
    });
    const parsed = JSON.parse(resultText(result));

    expect(parsed.weeks).toBe(8);
    expect(parsed.per_week).toEqual([
      { week: "2026-W23", sessions: 3 },
      { week: "2026-W24", sessions: 1 },
    ]);
  });

  it("divides weekly_sessions_avg by the requested weeks window, not weeks with data", async () => {
    const { fetchFn } = stubFrequency();
    const client = await connectTestClient(fetchFn);
    const result = await client.callTool({
      name: "get-training-frequency",
      arguments: { weeks: 8 },
    });
    const parsed = JSON.parse(resultText(result));

    // 4 distinct workouts total, over an 8-week window (only 2 weeks have data).
    expect(parsed.weekly_sessions_avg).toBe(0.5);
  });

  it("counts DISTINCT days per muscle group, excludes warmups, and sorts descending", async () => {
    const { fetchFn } = stubFrequency();
    const client = await connectTestClient(fetchFn);
    const result = await client.callTool({
      name: "get-training-frequency",
      arguments: { weeks: 8 },
    });
    const parsed = JSON.parse(resultText(result));

    const byMuscle: { muscle_group: string; avg_days_per_week: number }[] =
      parsed.muscle_group_frequency;
    const names = byMuscle.map((m) => m.muscle_group);

    // back had only a warmup set logged -> never counted.
    expect(names).not.toContain("back");
    expect(names).toContain("chest");
    expect(names).toContain("legs");
    expect(names).toContain("unknown");

    const chest = byMuscle.find((m) => m.muscle_group === "chest");
    // Chest was trained on w1 AND w2, both on 2026-06-01 (same day) plus 2026-06-10 ->
    // 2 DISTINCT days, not 3 workouts. round1(2/8) = 0.3.
    expect(chest?.avg_days_per_week).toBe(0.3);

    const legs = byMuscle.find((m) => m.muscle_group === "legs");
    expect(legs?.avg_days_per_week).toBe(0.1);

    const unknown = byMuscle.find((m) => m.muscle_group === "unknown");
    expect(unknown?.avg_days_per_week).toBe(0.1);

    // Sorted descending by avg_days_per_week; chest (2 days) must be first.
    const avgs = byMuscle.map((m) => m.avg_days_per_week);
    const sorted = [...avgs].sort((a, b) => b - a);
    expect(avgs).toEqual(sorted);
    expect(byMuscle[0].muscle_group).toBe("chest");
  });

  it("reports coverage from the workouts fetch", async () => {
    const { fetchFn } = stubFrequency();
    const client = await connectTestClient(fetchFn);
    const result = await client.callTool({
      name: "get-training-frequency",
      arguments: { weeks: 8 },
    });
    const parsed = JSON.parse(resultText(result));

    expect(parsed.coverage.workouts_analyzed).toBe(4);
    expect(typeof parsed.coverage.window_start).toBe("string");
    expect(parsed.coverage.truncated).toBe(false);
  });

  it("defaults weeks to 8", async () => {
    const client = await connectTestClient(
      stubFetch((url) =>
        url.pathname === "/v1/workouts"
          ? { body: { page: 1, page_count: 1, workouts: [] } }
          : undefined,
      ),
    );
    const result = await client.callTool({
      name: "get-training-frequency",
      arguments: {},
    });
    const parsed = JSON.parse(resultText(result));
    expect(parsed.weeks).toBe(8);
    expect(parsed.per_week).toEqual([]);
    expect(parsed.muscle_group_frequency).toEqual([]);
    expect(parsed.weekly_sessions_avg).toBe(0);
  });
});
