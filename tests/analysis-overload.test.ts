import { describe, expect, it } from "vitest";
import { connectTestClient, resultText, stubFetch } from "./helpers.js";

const EXERCISE_ID = "et1";

// Three sessions:
//  - w1 (2026-06-01): 2 working sets (100kg x5, 105kg x5) + 1 warmup (must be excluded)
//  - w2 (2026-06-15): 1 working set with weight but no reps (excluded from e1RM/tonnage,
//    still counts toward working_sets and can still set top_weight_kg), plus 1 normal set
//    (110kg x5)
//  - w3 (2026-07-01): 1 working set (120kg x3) — the best e1RM/top-weight session
const fixture = [
  {
    workout_id: "w1",
    workout_title: "Push Day 1",
    workout_start_time: "2026-06-01T10:00:00Z",
    workout_end_time: "2026-06-01T11:00:00Z",
    exercise_template_id: EXERCISE_ID,
    weight_kg: 40,
    reps: 12,
    set_type: "warmup",
  },
  {
    workout_id: "w1",
    workout_title: "Push Day 1",
    workout_start_time: "2026-06-01T10:00:00Z",
    workout_end_time: "2026-06-01T11:00:00Z",
    exercise_template_id: EXERCISE_ID,
    weight_kg: 100,
    reps: 5,
    set_type: "normal",
  },
  {
    workout_id: "w1",
    workout_title: "Push Day 1",
    workout_start_time: "2026-06-01T10:00:00Z",
    workout_end_time: "2026-06-01T11:00:00Z",
    exercise_template_id: EXERCISE_ID,
    weight_kg: 105,
    reps: 5,
    set_type: "normal",
  },
  {
    workout_id: "w2",
    workout_title: "Push Day 2",
    workout_start_time: "2026-06-15T10:00:00Z",
    workout_end_time: "2026-06-15T11:00:00Z",
    exercise_template_id: EXERCISE_ID,
    weight_kg: 108,
    reps: null,
    set_type: "normal",
  },
  {
    workout_id: "w2",
    workout_title: "Push Day 2",
    workout_start_time: "2026-06-15T10:00:00Z",
    workout_end_time: "2026-06-15T11:00:00Z",
    exercise_template_id: EXERCISE_ID,
    weight_kg: 110,
    reps: 5,
    set_type: "normal",
  },
  {
    workout_id: "w3",
    workout_title: "Push Day 3",
    workout_start_time: "2026-07-01T10:00:00Z",
    workout_end_time: "2026-07-01T11:00:00Z",
    exercise_template_id: EXERCISE_ID,
    weight_kg: 120,
    reps: 3,
    set_type: "normal",
  },
];

function stubHistory(entries: unknown[]) {
  return stubFetch((url) =>
    url.pathname === `/v1/exercise_history/${EXERCISE_ID}`
      ? { body: { exercise_history: entries } }
      : undefined,
  );
}

describe("get-progressive-overload-report", () => {
  it("is registered", async () => {
    const client = await connectTestClient(stubFetch(() => undefined));
    const { tools } = await client.listTools();
    expect(tools.map((t) => t.name)).toContain(
      "get-progressive-overload-report",
    );
  });

  it("forwards start_date/end_date derived from weeks", async () => {
    let seenParams: URLSearchParams | undefined;
    const client = await connectTestClient(
      stubFetch((url) => {
        if (url.pathname === `/v1/exercise_history/${EXERCISE_ID}`) {
          seenParams = url.searchParams;
          return { body: { exercise_history: [] } };
        }
        return undefined;
      }),
    );
    await client.callTool({
      name: "get-progressive-overload-report",
      arguments: { exerciseTemplateId: EXERCISE_ID, weeks: 6 },
    });
    expect(seenParams?.has("start_date")).toBe(true);
    expect(seenParams?.has("end_date")).toBe(true);
    const start = new Date(seenParams?.get("start_date") ?? "");
    const end = new Date(seenParams?.get("end_date") ?? "");
    const diffDays = (end.getTime() - start.getTime()) / (24 * 60 * 60 * 1000);
    expect(diffDays).toBeCloseTo(6 * 7, 5);
  });

  it("groups sets into sessions, excludes warmups, and sorts ascending by date", async () => {
    const client = await connectTestClient(stubHistory(fixture));
    const result = await client.callTool({
      name: "get-progressive-overload-report",
      arguments: { exerciseTemplateId: EXERCISE_ID, weeks: 12 },
    });
    const parsed = JSON.parse(resultText(result));

    expect(parsed.exercise_template_id).toBe(EXERCISE_ID);
    expect(parsed.weeks).toBe(12);
    expect(parsed.sessions).toHaveLength(3);
    expect(parsed.sessions.map((s: { date: string }) => s.date)).toEqual([
      "2026-06-01T10:00:00Z",
      "2026-06-15T10:00:00Z",
      "2026-07-01T10:00:00Z",
    ]);
  });

  it("computes top_weight_kg, best_e1RM_kg, working_sets, and tonnage per session", async () => {
    const client = await connectTestClient(stubHistory(fixture));
    const result = await client.callTool({
      name: "get-progressive-overload-report",
      arguments: { exerciseTemplateId: EXERCISE_ID, weeks: 12 },
    });
    const parsed = JSON.parse(resultText(result));
    const [s1, s2, s3] = parsed.sessions;

    // Session 1: warmup excluded, 100x5 and 105x5 remain.
    expect(s1.working_sets).toBe(2);
    expect(s1.top_weight_kg).toBe(105);
    // Epley: 105 * (1 + 5/30) = 122.5
    expect(s1.best_e1RM_kg).toBeCloseTo(122.5, 1);
    expect(s1.session_tonnage_kg).toBeCloseTo(100 * 5 + 105 * 5, 1);

    // Session 2: 108kg set has no reps -> excluded from e1RM/tonnage but still a working set
    // and still eligible for top_weight_kg; 110x5 is the other set.
    expect(s2.working_sets).toBe(2);
    expect(s2.top_weight_kg).toBe(110);
    // Epley: 110 * (1 + 5/30) = 128.33...
    expect(s2.best_e1RM_kg).toBeCloseTo(128.3, 1);
    expect(s2.session_tonnage_kg).toBeCloseTo(110 * 5, 1);

    // Session 3: single 120x3 set.
    expect(s3.working_sets).toBe(1);
    expect(s3.top_weight_kg).toBe(120);
    // Epley: 120 * (1 + 3/30) = 132
    expect(s3.best_e1RM_kg).toBeCloseTo(132, 1);
    expect(s3.session_tonnage_kg).toBeCloseTo(120 * 3, 1);
  });

  it("computes trend delta/pct/peak from first to last session", async () => {
    const client = await connectTestClient(stubHistory(fixture));
    const result = await client.callTool({
      name: "get-progressive-overload-report",
      arguments: { exerciseTemplateId: EXERCISE_ID, weeks: 12 },
    });
    const parsed = JSON.parse(resultText(result));

    // first = 122.5 (session 1), last = 132 (session 3), peak = 132 (session 3)
    expect(parsed.trend.first_e1RM_kg).toBeCloseTo(122.5, 1);
    expect(parsed.trend.last_e1RM_kg).toBeCloseTo(132, 1);
    expect(parsed.trend.delta_kg).toBeCloseTo(132 - 122.5, 1);
    expect(parsed.trend.pct_change).toBeCloseTo(
      ((132 - 122.5) / 122.5) * 100,
      1,
    );
    expect(parsed.trend.peak_e1RM_kg).toBeCloseTo(132, 1);
  });

  it("reports coverage with workouts_analyzed = session count and truncated: false", async () => {
    const client = await connectTestClient(stubHistory(fixture));
    const result = await client.callTool({
      name: "get-progressive-overload-report",
      arguments: { exerciseTemplateId: EXERCISE_ID, weeks: 12 },
    });
    const parsed = JSON.parse(resultText(result));

    expect(parsed.coverage.workouts_analyzed).toBe(3);
    expect(parsed.coverage.truncated).toBe(false);
    expect(parsed.coverage.earliest_workout_seen).toBe("2026-06-01T10:00:00Z");
    expect(typeof parsed.coverage.window_start).toBe("string");
  });

  it("returns empty sessions and a note when there are no working sets in the window", async () => {
    const onlyWarmups = [
      {
        workout_id: "w9",
        workout_title: "Warmup Only",
        workout_start_time: "2026-06-01T10:00:00Z",
        workout_end_time: "2026-06-01T10:10:00Z",
        exercise_template_id: EXERCISE_ID,
        weight_kg: 40,
        reps: 10,
        set_type: "warmup",
      },
    ];
    const client = await connectTestClient(stubHistory(onlyWarmups));
    const result = await client.callTool({
      name: "get-progressive-overload-report",
      arguments: { exerciseTemplateId: EXERCISE_ID, weeks: 12 },
    });
    const parsed = JSON.parse(resultText(result));

    expect(parsed.sessions).toEqual([]);
    expect(typeof parsed.note).toBe("string");
    expect(parsed.note.length).toBeGreaterThan(0);
    expect(parsed.trend.delta_kg).toBe(0);
    expect(parsed.coverage.workouts_analyzed).toBe(0);
    expect(parsed.coverage.earliest_workout_seen).toBeUndefined();
  });

  it("handles a genuinely empty history response the same way", async () => {
    const client = await connectTestClient(stubHistory([]));
    const result = await client.callTool({
      name: "get-progressive-overload-report",
      arguments: { exerciseTemplateId: EXERCISE_ID },
    });
    const parsed = JSON.parse(resultText(result));

    expect(parsed.sessions).toEqual([]);
    expect(parsed.weeks).toBe(12); // default
    expect(typeof parsed.note).toBe("string");
  });
});
