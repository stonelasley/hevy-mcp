import { HevyApiError } from "../client.js";
import type { HevyClient } from "../client.js";

export interface Coverage {
  workouts_analyzed: number;
  window_start: string; // ISO
  earliest_workout_seen: string | null; // ISO of oldest workout fetched, or null if none
  truncated: boolean; // true if the page cap stopped us before covering window_start
}

const WORKING_SET_TYPES = new Set(["normal", "failure", "dropset"]);

/** Epley estimated 1-rep max. weightKg*(1+reps/30). Returns 0 if weightKg<=0 or reps<1. */
export function epley1RM(weightKg: number, reps: number): number {
  if (weightKg <= 0 || reps < 1) return 0;
  return weightKg * (1 + reps / 30);
}

/** A "working set" = type/set_type is one of normal|failure|dropset. Warmups and unknown => false.
 * Workout sets carry `type`; exercise-history entries carry `set_type`. Handle both keys. */
export function isWorkingSet(set: {
  type?: string | null;
  set_type?: string | null;
}): boolean {
  const kind = set.type ?? set.set_type;
  if (!kind) return false;
  return WORKING_SET_TYPES.has(kind);
}

/** ISO-8601 week label "YYYY-Www" (Monday-start, ISO week-numbering year). e.g. "2026-W30". */
export function isoWeek(date: string | Date): string {
  const input = typeof date === "string" ? new Date(date) : date;
  // Normalize to a UTC-midnight date so weekday math is unaffected by time-of-day/offset.
  const d = new Date(
    Date.UTC(input.getUTCFullYear(), input.getUTCMonth(), input.getUTCDate()),
  );
  // ISO weekday: Monday=1 .. Sunday=7.
  const isoDayNum = d.getUTCDay() || 7;
  // Shift to the Thursday of this ISO week — the ISO week-numbering year is the year of that Thursday.
  d.setUTCDate(d.getUTCDate() + 4 - isoDayNum);
  const isoYearStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
  const weekNo = Math.ceil(
    ((d.getTime() - isoYearStart.getTime()) / 86_400_000 + 1) / 7,
  );
  return `${d.getUTCFullYear()}-W${String(weekNo).padStart(2, "0")}`;
}

/** Convert a lookback window to an ISO date range ending at `now` (default: current date).
 * startIso = now minus weeks*7 days. Both returned as ISO 8601 strings. */
export function weeksToWindow(
  weeks: number,
  now: Date = new Date(),
): { startIso: string; endIso: string } {
  const start = new Date(now.getTime() - weeks * 7 * 24 * 60 * 60 * 1000);
  return { startIso: start.toISOString(), endIso: now.toISOString() };
}

const DEFAULT_MAX_PAGES = 30;

/** Page GET /v1/workouts (most-recent-first) accumulating workouts with start_time >= startIso.
 * Requests pageSize=10 per page (API max). Stop when a workout older than startIso is seen OR
 * maxPages (default 30) is reached. Returns the collected workouts (each raw, incl.
 * exercises[].sets[]) and a Coverage summary. Uses client.get directly (NOT client.paginate). */
export async function fetchWorkoutsSince(
  client: HevyClient,
  opts: { startIso: string; maxPages?: number },
): Promise<{ workouts: Array<Record<string, unknown>>; coverage: Coverage }> {
  const { startIso, maxPages = DEFAULT_MAX_PAGES } = opts;
  const workouts: Array<Record<string, unknown>> = [];
  // Assume the cap was hit unless we find an explicit reason to stop earlier
  // (window boundary reached, or the account simply ran out of workouts).
  let truncated = true;

  for (let page = 1; page <= maxPages; page++) {
    const data = (await client.get("/v1/workouts", {
      page,
      pageSize: 10,
    })) as Record<string, unknown>;
    const pageCount =
      typeof data.page_count === "number" ? data.page_count : page;
    const pageWorkouts =
      (data.workouts as Array<Record<string, unknown>> | undefined) ?? [];

    if (pageWorkouts.length === 0) {
      truncated = false;
      break;
    }

    let boundaryHit = false;
    for (const workout of pageWorkouts) {
      const startTime = workout.start_time;
      if (typeof startTime === "string" && startTime >= startIso) {
        workouts.push(workout);
      } else {
        boundaryHit = true;
        break;
      }
    }

    if (boundaryHit) {
      truncated = false;
      break;
    }
    if (page >= pageCount) {
      truncated = false;
      break;
    }
  }

  const oldest = workouts.at(-1);
  const earliestWorkoutSeen =
    oldest && typeof oldest.start_time === "string" ? oldest.start_time : null;

  return {
    workouts,
    coverage: {
      workouts_analyzed: workouts.length,
      window_start: startIso,
      earliest_workout_seen: earliestWorkoutSeen,
      truncated,
    },
  };
}

/** For each DISTINCT id: GET /v1/exercise_templates/{id}, read primary_muscle_group.
 * Dedupe ids (fetch each at most once). Missing/absent primary_muscle_group => omit that id
 * from the map (callers treat missing as "unknown"). Tolerate a template fetch 404 by skipping it. */
export async function buildPrimaryMuscleMap(
  client: HevyClient,
  templateIds: string[],
): Promise<Map<string, string>> {
  const map = new Map<string, string>();
  const seen = new Set<string>();

  for (const id of templateIds) {
    if (seen.has(id)) continue;
    seen.add(id);

    let template: Record<string, unknown> | null;
    try {
      template = (await client.get(`/v1/exercise_templates/${id}`)) as Record<
        string,
        unknown
      > | null;
    } catch (err) {
      if (err instanceof HevyApiError && err.status === 404) continue;
      throw err;
    }

    const group = template?.primary_muscle_group;
    if (typeof group === "string" && group.length > 0) {
      map.set(id, group);
    }
  }

  return map;
}
