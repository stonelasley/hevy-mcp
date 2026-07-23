import { describe, expect, it } from "vitest";
import { connectTestClient, resultText, stubFetch } from "./helpers.js";

// Two exercise templates: et-chest (chest) and et-back (back). et-unknown has no template
// mapping at all (never fetched -> stubFetch returns 404 -> omitted from map -> "unknown").
//
// Two workouts in two different ISO weeks:
//  - w1 (2026-06-01, Monday, 2026-W23): chest exercise with 1 warmup (excluded) + 2 working
//    sets (100kg x5, 100kg x5 => 1000kg tonnage, 2 sets); back exercise with 1 working set
//    (bodyweight: no weight_kg, 8 reps => 0 tonnage, 1 set).
//  - w2 (2026-06-10, Wednesday, 2026-W24): chest exercise with 1 working set (110kg x5 => 550kg,
//    1 set); unknown-template exercise with 1 working set (50kg x10 => 500kg, 1 set).
const workoutsPage1 = {
  page: 1,
  page_count: 1,
  workouts: [
    {
      id: "w2",
      start_time: "2026-06-10T10:00:00Z",
      exercises: [
        {
          exercise_template_id: "et-chest",
          sets: [{ type: "normal", weight_kg: 110, reps: 5 }],
        },
        {
          exercise_template_id: "et-unknown",
          sets: [{ type: "normal", weight_kg: 50, reps: 10 }],
        },
      ],
    },
    {
      id: "w1",
      start_time: "2026-06-01T10:00:00Z",
      exercises: [
        {
          exercise_template_id: "et-chest",
          sets: [
            { type: "warmup", weight_kg: 40, reps: 12 },
            { type: "normal", weight_kg: 100, reps: 5 },
            { type: "normal", weight_kg: 100, reps: 5 },
          ],
        },
        {
          exercise_template_id: "et-back",
          sets: [{ type: "normal", weight_kg: null, reps: 8 }],
        },
      ],
    },
  ],
};

function stubVolume() {
  const workoutUrls: URL[] = [];
  const templateCalls: string[] = [];
  const fetchFn = stubFetch((url) => {
    if (url.pathname === "/v1/workouts") {
      workoutUrls.push(url);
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
    if (url.pathname === "/v1/exercise_templates/et-unknown") {
      templateCalls.push(url.pathname);
      return { status: 404, body: { error: "not found" } };
    }
    return undefined;
  });
  return { fetchFn, workoutUrls, templateCalls };
}

describe("get-volume-by-muscle-group", () => {
  it("is registered", async () => {
    const client = await connectTestClient(stubFetch(() => undefined));
    const { tools } = await client.listTools();
    expect(tools.map((t) => t.name)).toContain("get-volume-by-muscle-group");
  });

  it("pages workouts with pageSize=10 and fetches each distinct template once", async () => {
    const { fetchFn, workoutUrls, templateCalls } = stubVolume();
    const client = await connectTestClient(fetchFn);
    await client.callTool({
      name: "get-volume-by-muscle-group",
      arguments: { weeks: 8 },
    });

    expect(workoutUrls.length).toBeGreaterThan(0);
    expect(
      workoutUrls.every((u) => u.searchParams.get("pageSize") === "10"),
    ).toBe(true);
    expect(
      templateCalls.filter((p) => p === "/v1/exercise_templates/et-chest"),
    ).toHaveLength(1);
    expect(
      templateCalls.filter((p) => p === "/v1/exercise_templates/et-back"),
    ).toHaveLength(1);
  });

  it("excludes warmups and buckets sets/tonnage per muscle group and week", async () => {
    const { fetchFn } = stubVolume();
    const client = await connectTestClient(fetchFn);
    const result = await client.callTool({
      name: "get-volume-by-muscle-group",
      arguments: { weeks: 8 },
    });
    const parsed = JSON.parse(resultText(result));

    expect(parsed.weeks).toBe(8);
    const byGroup: Record<string, unknown>[] = parsed.by_muscle_group;
    const groupNames = byGroup.map((g) => g.muscle_group);
    expect(groupNames).toContain("chest");
    expect(groupNames).toContain("back");
    expect(groupNames).toContain("unknown");

    const chest = byGroup.find((g) => g.muscle_group === "chest") as {
      per_week: { week: string; sets: number; tonnage_kg: number }[];
      weekly_avg_sets: number;
      weekly_avg_tonnage_kg: number;
    };
    // Chest: w1 (2026-W23) 2 sets, 1000kg tonnage (warmup excluded); w2 (2026-W24) 1 set, 550kg.
    expect(chest.per_week).toEqual([
      { week: "2026-W23", sets: 2, tonnage_kg: 1000 },
      { week: "2026-W24", sets: 1, tonnage_kg: 550 },
    ]);
    // Total 3 sets, 1550kg tonnage over the 8-week window -> averages divide by 8, not by 2.
    expect(chest.weekly_avg_sets).toBeCloseTo(3 / 8, 1);
    expect(chest.weekly_avg_tonnage_kg).toBeCloseTo(1550 / 8, 0);

    const back = byGroup.find((g) => g.muscle_group === "back") as {
      per_week: { week: string; sets: number; tonnage_kg: number }[];
    };
    // Back: bodyweight set (no weight_kg) still counts as a set with 0 tonnage.
    expect(back.per_week).toEqual([
      { week: "2026-W23", sets: 1, tonnage_kg: 0 },
    ]);

    const unknown = byGroup.find((g) => g.muscle_group === "unknown") as {
      per_week: { week: string; sets: number; tonnage_kg: number }[];
    };
    // Unknown template (404'd) is still attributed and counted, not dropped.
    expect(unknown.per_week).toEqual([
      { week: "2026-W24", sets: 1, tonnage_kg: 500 },
    ]);
  });

  it("sorts by_muscle_group by weekly_avg_sets descending", async () => {
    const { fetchFn } = stubVolume();
    const client = await connectTestClient(fetchFn);
    const result = await client.callTool({
      name: "get-volume-by-muscle-group",
      arguments: { weeks: 8 },
    });
    const parsed = JSON.parse(resultText(result));
    const avgSets = parsed.by_muscle_group.map(
      (g: { weekly_avg_sets: number }) => g.weekly_avg_sets,
    );
    const sorted = [...avgSets].sort((a, b) => b - a);
    expect(avgSets).toEqual(sorted);
    // Chest has the most sets (3), so it should be first.
    expect(parsed.by_muscle_group[0].muscle_group).toBe("chest");
  });

  it("reports coverage from the workouts fetch", async () => {
    const { fetchFn } = stubVolume();
    const client = await connectTestClient(fetchFn);
    const result = await client.callTool({
      name: "get-volume-by-muscle-group",
      arguments: { weeks: 8 },
    });
    const parsed = JSON.parse(resultText(result));

    expect(parsed.coverage.workouts_analyzed).toBe(2);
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
      name: "get-volume-by-muscle-group",
      arguments: {},
    });
    const parsed = JSON.parse(resultText(result));
    expect(parsed.weeks).toBe(8);
    expect(parsed.by_muscle_group).toEqual([]);
  });
});
