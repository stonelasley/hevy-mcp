import { describe, expect, it } from "vitest";
import {
  buildPrimaryMuscleMap,
  epley1RM,
  fetchWorkoutsSince,
  isWorkingSet,
  isoWeek,
  weeksToWindow,
} from "../src/analysis/index.js";
import { HevyClient } from "../src/client.js";
import { stubFetch } from "./helpers.js";

describe("epley1RM", () => {
  it("computes the Epley estimated 1RM for a known value", () => {
    expect(epley1RM(100, 10)).toBeCloseTo(133.33, 2);
  });

  it("returns 0 for reps < 1", () => {
    expect(epley1RM(100, 0)).toBe(0);
  });

  it("returns 0 for weightKg <= 0", () => {
    expect(epley1RM(0, 5)).toBe(0);
    expect(epley1RM(-10, 5)).toBe(0);
  });
});

describe("isWorkingSet", () => {
  it("is true for normal/failure/dropset via `type`", () => {
    expect(isWorkingSet({ type: "normal" })).toBe(true);
    expect(isWorkingSet({ type: "failure" })).toBe(true);
    expect(isWorkingSet({ type: "dropset" })).toBe(true);
  });

  it("is true for normal/failure/dropset via `set_type`", () => {
    expect(isWorkingSet({ set_type: "normal" })).toBe(true);
    expect(isWorkingSet({ set_type: "failure" })).toBe(true);
    expect(isWorkingSet({ set_type: "dropset" })).toBe(true);
  });

  it("is false for warmup", () => {
    expect(isWorkingSet({ type: "warmup" })).toBe(false);
    expect(isWorkingSet({ set_type: "warmup" })).toBe(false);
  });

  it("is false when neither key is present", () => {
    expect(isWorkingSet({})).toBe(false);
  });
});

describe("isoWeek", () => {
  it("computes a mid-year date", () => {
    expect(isoWeek("2026-07-23")).toBe("2026-W30");
  });

  it("handles a Thursday-based ISO year start", () => {
    expect(isoWeek("2026-01-01")).toBe("2026-W01");
  });

  it("handles the year-boundary case where a late-December date belongs to next ISO year", () => {
    // 2025-12-29 is a Monday and starts the week containing 2026-01-01 (Thursday).
    expect(isoWeek("2025-12-29")).toBe("2026-W01");
  });

  it("handles the year-boundary case where an early-January date belongs to the previous ISO year", () => {
    // 2019-12-30 is a Monday and starts the week containing 2020-01-02 (Thursday) -> 2020-W01.
    expect(isoWeek("2019-12-30")).toBe("2020-W01");
  });

  it("accepts a Date object", () => {
    expect(isoWeek(new Date("2026-07-23T00:00:00Z"))).toBe("2026-W30");
  });
});

describe("weeksToWindow", () => {
  it("computes startIso as now minus weeks*7 days", () => {
    const now = new Date("2026-07-23T12:00:00.000Z");
    const { startIso, endIso } = weeksToWindow(8, now);
    expect(endIso).toBe(now.toISOString());
    expect(startIso).toBe(
      new Date(now.getTime() - 8 * 7 * 24 * 60 * 60 * 1000).toISOString(),
    );
  });

  it("defaults now to the current date when omitted", () => {
    const before = Date.now();
    const { endIso } = weeksToWindow(1);
    const after = Date.now();
    const endMs = new Date(endIso).getTime();
    expect(endMs).toBeGreaterThanOrEqual(before);
    expect(endMs).toBeLessThanOrEqual(after);
  });
});

/** Fake dataset of `total` workouts, most-recent-first, one per day counting back from
 * `latest`, served in pages of 10 (Hevy API max). */
function pagedWorkouts(
  total: number,
  latest: string,
  capture?: URL[],
): typeof fetch {
  const latestMs = new Date(latest).getTime();
  const all = Array.from({ length: total }, (_, i) => ({
    id: `w${i + 1}`,
    start_time: new Date(latestMs - i * 24 * 60 * 60 * 1000).toISOString(),
    exercises: [],
  }));
  const pageCount = Math.max(1, Math.ceil(total / 10));
  return stubFetch((url) => {
    capture?.push(url);
    const page = Number(url.searchParams.get("page") ?? "1");
    return {
      body: {
        page,
        page_count: pageCount,
        workouts: all.slice((page - 1) * 10, page * 10),
      },
    };
  });
}

describe("fetchWorkoutsSince", () => {
  it("stops paging once a workout older than the window is seen and requests pageSize=10", async () => {
    const urls: URL[] = [];
    // 25 workouts, one per day, most recent = 2026-07-23. Window start = 2026-07-10 (13 days back)
    // should cover workouts w1..w14 (2026-07-23 down through 2026-07-10 inclusive).
    const client = new HevyClient({
      apiKey: "k",
      fetchFn: pagedWorkouts(25, "2026-07-23T00:00:00.000Z", urls),
    });
    const { workouts, coverage } = await fetchWorkoutsSince(client, {
      startIso: "2026-07-10T00:00:00.000Z",
    });
    expect(workouts).toHaveLength(14);
    expect(workouts[0]).toMatchObject({ id: "w1" });
    expect(workouts.at(-1)).toMatchObject({ id: "w14" });
    expect(coverage).toEqual({
      workouts_analyzed: 14,
      window_start: "2026-07-10T00:00:00.000Z",
      earliest_workout_seen: workouts.at(-1)?.start_time,
      truncated: false,
    });
    expect(urls.every((u) => u.searchParams.get("pageSize") === "10")).toBe(
      true,
    );
  });

  it("reports truncated:true and correct coverage when maxPages is hit before the boundary", async () => {
    // 100 workouts (10 pages), one per day. Window start is far older than what 2 pages can reach.
    const client = new HevyClient({
      apiKey: "k",
      fetchFn: pagedWorkouts(100, "2026-07-23T00:00:00.000Z"),
    });
    const { workouts, coverage } = await fetchWorkoutsSince(client, {
      startIso: "2020-01-01T00:00:00.000Z",
      maxPages: 2,
    });
    expect(workouts).toHaveLength(20);
    expect(coverage.workouts_analyzed).toBe(20);
    expect(coverage.truncated).toBe(true);
    expect(coverage.earliest_workout_seen).toBe(workouts.at(-1)?.start_time);
  });

  it("handles an empty account", async () => {
    const client = new HevyClient({
      apiKey: "k",
      fetchFn: pagedWorkouts(0, "2026-07-23T00:00:00.000Z"),
    });
    const { workouts, coverage } = await fetchWorkoutsSince(client, {
      startIso: "2020-01-01T00:00:00.000Z",
    });
    expect(workouts).toEqual([]);
    expect(coverage).toEqual({
      workouts_analyzed: 0,
      window_start: "2020-01-01T00:00:00.000Z",
      earliest_workout_seen: null,
      truncated: false,
    });
  });

  it("is not truncated when the account has fewer workouts than the window requires", async () => {
    // 5 workouts total (1 page); window reaches back further than the account's history.
    const client = new HevyClient({
      apiKey: "k",
      fetchFn: pagedWorkouts(5, "2026-07-23T00:00:00.000Z"),
    });
    const { workouts, coverage } = await fetchWorkoutsSince(client, {
      startIso: "2000-01-01T00:00:00.000Z",
    });
    expect(workouts).toHaveLength(5);
    expect(coverage.truncated).toBe(false);
  });
});

describe("buildPrimaryMuscleMap", () => {
  it("dedupes ids, fetching each distinct id at most once", async () => {
    const calls: string[] = [];
    const client = new HevyClient({
      apiKey: "k",
      fetchFn: stubFetch((url) => {
        calls.push(url.pathname);
        if (url.pathname === "/v1/exercise_templates/et1") {
          return { body: { id: "et1", primary_muscle_group: "chest" } };
        }
        return undefined;
      }),
    });
    const map = await buildPrimaryMuscleMap(client, ["et1", "et1", "et1"]);
    expect(map.get("et1")).toBe("chest");
    expect(
      calls.filter((p) => p === "/v1/exercise_templates/et1"),
    ).toHaveLength(1);
  });

  it("maps id -> primary_muscle_group for multiple distinct ids", async () => {
    const client = new HevyClient({
      apiKey: "k",
      fetchFn: stubFetch((url) => {
        if (url.pathname === "/v1/exercise_templates/et1") {
          return { body: { id: "et1", primary_muscle_group: "chest" } };
        }
        if (url.pathname === "/v1/exercise_templates/et2") {
          return { body: { id: "et2", primary_muscle_group: "back" } };
        }
        return undefined;
      }),
    });
    const map = await buildPrimaryMuscleMap(client, ["et1", "et2"]);
    expect(map).toEqual(
      new Map([
        ["et1", "chest"],
        ["et2", "back"],
      ]),
    );
  });

  it("skips a 404 template instead of throwing", async () => {
    const client = new HevyClient({
      apiKey: "k",
      fetchFn: stubFetch((url) => {
        if (url.pathname === "/v1/exercise_templates/et1") {
          return { body: { id: "et1", primary_muscle_group: "chest" } };
        }
        if (url.pathname === "/v1/exercise_templates/missing") {
          return { status: 404, body: { error: "not found" } };
        }
        return undefined;
      }),
    });
    const map = await buildPrimaryMuscleMap(client, ["et1", "missing"]);
    expect(map.get("et1")).toBe("chest");
    expect(map.has("missing")).toBe(false);
    expect(map.size).toBe(1);
  });

  it("omits an id whose template has no primary_muscle_group", async () => {
    const client = new HevyClient({
      apiKey: "k",
      fetchFn: stubFetch((url) =>
        url.pathname === "/v1/exercise_templates/et1"
          ? { body: { id: "et1" } }
          : undefined,
      ),
    });
    const map = await buildPrimaryMuscleMap(client, ["et1"]);
    expect(map.has("et1")).toBe(false);
  });
});
