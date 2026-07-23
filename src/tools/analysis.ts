import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import {
  buildPrimaryMuscleMap,
  epley1RM,
  fetchWorkoutsSince,
  isWorkingSet,
  isoWeek,
  weeksToWindow,
} from "../analysis/index.js";
import type { HevyClient } from "../client.js";
import { respond } from "../tool-helpers.js";

const UNKNOWN_MUSCLE_GROUP = "unknown";

interface WorkoutSet {
  type?: string | null;
  weight_kg?: number | null;
  reps?: number | null;
  [key: string]: unknown;
}

interface WorkoutExercise {
  exercise_template_id?: string | null;
  sets?: WorkoutSet[];
  [key: string]: unknown;
}

interface Workout {
  start_time?: string;
  exercises?: WorkoutExercise[];
  [key: string]: unknown;
}

interface WeekBucket {
  sets: number;
  tonnage_kg: number;
}

interface MuscleGroupWeek {
  week: string;
  sets: number;
  tonnage_kg: number;
}

interface MuscleGroupSummary {
  muscle_group: string;
  weekly_avg_sets: number;
  weekly_avg_tonnage_kg: number;
  per_week: MuscleGroupWeek[];
}

/** Collect every distinct exercise_template_id referenced across a set of workouts. */
function collectTemplateIds(workouts: Workout[]): string[] {
  const ids = new Set<string>();
  for (const workout of workouts) {
    for (const exercise of workout.exercises ?? []) {
      if (typeof exercise.exercise_template_id === "string") {
        ids.add(exercise.exercise_template_id);
      }
    }
  }
  return [...ids];
}

/** Bucket working sets by (muscle_group, ISO week), summing set counts and tonnage. */
function buildVolumeBuckets(
  workouts: Workout[],
  muscleMap: Map<string, string>,
): Map<string, Map<string, WeekBucket>> {
  const byMuscleGroup = new Map<string, Map<string, WeekBucket>>();

  for (const workout of workouts) {
    const startTime = workout.start_time;
    if (typeof startTime !== "string") continue;
    const week = isoWeek(startTime);

    for (const exercise of workout.exercises ?? []) {
      const templateId = exercise.exercise_template_id;
      const muscleGroup =
        (typeof templateId === "string"
          ? muscleMap.get(templateId)
          : undefined) ?? UNKNOWN_MUSCLE_GROUP;

      for (const set of exercise.sets ?? []) {
        if (!isWorkingSet(set)) continue;

        let weekMap = byMuscleGroup.get(muscleGroup);
        if (!weekMap) {
          weekMap = new Map<string, WeekBucket>();
          byMuscleGroup.set(muscleGroup, weekMap);
        }
        let bucket = weekMap.get(week);
        if (!bucket) {
          bucket = { sets: 0, tonnage_kg: 0 };
          weekMap.set(week, bucket);
        }
        bucket.sets += 1;
        const weight = typeof set.weight_kg === "number" ? set.weight_kg : null;
        const reps = typeof set.reps === "number" ? set.reps : null;
        if (weight !== null && reps !== null) {
          bucket.tonnage_kg += weight * reps;
        }
      }
    }
  }

  return byMuscleGroup;
}

/** Summarize per-muscle-group buckets into the tool's output shape: weekly averages over the
 * full requested window (not just weeks with data), sorted most-trained first. */
function summarizeVolume(
  byMuscleGroup: Map<string, Map<string, WeekBucket>>,
  weeks: number,
): MuscleGroupSummary[] {
  const summaries: MuscleGroupSummary[] = [];

  for (const [muscleGroup, weekMap] of byMuscleGroup) {
    let totalSets = 0;
    let totalTonnage = 0;
    const perWeek: MuscleGroupWeek[] = [];

    for (const [week, bucket] of weekMap) {
      totalSets += bucket.sets;
      totalTonnage += bucket.tonnage_kg;
      perWeek.push({
        week,
        sets: bucket.sets,
        tonnage_kg: round1(bucket.tonnage_kg),
      });
    }

    perWeek.sort((a, b) => a.week.localeCompare(b.week));

    summaries.push({
      muscle_group: muscleGroup,
      weekly_avg_sets: round1(totalSets / weeks),
      weekly_avg_tonnage_kg: round1(totalTonnage / weeks),
      per_week: perWeek,
    });
  }

  summaries.sort((a, b) => b.weekly_avg_sets - a.weekly_avg_sets);
  return summaries;
}

interface PerWeekSessions {
  week: string;
  sessions: number;
}

interface MuscleGroupFrequency {
  muscle_group: string;
  avg_days_per_week: number;
}

interface FrequencyData {
  sessionsByWeek: Map<string, Set<string>>; // ISO week -> set of distinct workout ids
  muscleDays: Map<string, Set<string>>; // muscle_group -> set of distinct calendar dates ("YYYY-MM-DD")
}

/** Bucket distinct workouts by ISO week (for session counts) and distinct (muscle_group, day)
 * hits (for training-frequency-per-muscle). A muscle is "hit" on a calendar day if at least one
 * working set that day, in any workout, targets that muscle's primary group. */
function buildFrequencyData(
  workouts: Workout[],
  muscleMap: Map<string, string>,
): FrequencyData {
  const sessionsByWeek = new Map<string, Set<string>>();
  const muscleDays = new Map<string, Set<string>>();

  workouts.forEach((workout, index) => {
    const startTime = workout.start_time;
    if (typeof startTime !== "string") return;
    const week = isoWeek(startTime);
    const day = startTime.slice(0, 10);
    const workoutId =
      typeof workout.id === "string" ? workout.id : `#${index}:${startTime}`;

    let weekSet = sessionsByWeek.get(week);
    if (!weekSet) {
      weekSet = new Set<string>();
      sessionsByWeek.set(week, weekSet);
    }
    weekSet.add(workoutId);

    const muscleGroupsHit = new Set<string>();
    for (const exercise of workout.exercises ?? []) {
      const templateId = exercise.exercise_template_id;
      const muscleGroup =
        (typeof templateId === "string"
          ? muscleMap.get(templateId)
          : undefined) ?? UNKNOWN_MUSCLE_GROUP;

      const hasWorkingSet = (exercise.sets ?? []).some((set) =>
        isWorkingSet(set),
      );
      if (hasWorkingSet) {
        muscleGroupsHit.add(muscleGroup);
      }
    }

    for (const muscleGroup of muscleGroupsHit) {
      let daySet = muscleDays.get(muscleGroup);
      if (!daySet) {
        daySet = new Set<string>();
        muscleDays.set(muscleGroup, daySet);
      }
      daySet.add(day);
    }
  });

  return { sessionsByWeek, muscleDays };
}

/** Summarize frequency data into the tool's output shape: ascending per-week session counts,
 * and muscle-group frequency (avg distinct training days/week) sorted most-trained first. */
function summarizeFrequency(
  { sessionsByWeek, muscleDays }: FrequencyData,
  weeks: number,
): {
  weekly_sessions_avg: number;
  per_week: PerWeekSessions[];
  muscle_group_frequency: MuscleGroupFrequency[];
} {
  const perWeek: PerWeekSessions[] = [...sessionsByWeek.entries()]
    .map(([week, ids]) => ({ week, sessions: ids.size }))
    .sort((a, b) => a.week.localeCompare(b.week));

  const totalDistinctWorkouts = perWeek.reduce(
    (sum, { sessions }) => sum + sessions,
    0,
  );

  const muscleGroupFrequency: MuscleGroupFrequency[] = [...muscleDays.entries()]
    .map(([muscle_group, days]) => ({
      muscle_group,
      avg_days_per_week: round1(days.size / weeks),
    }))
    .sort((a, b) => b.avg_days_per_week - a.avg_days_per_week);

  return {
    weekly_sessions_avg: round1(totalDistinctWorkouts / weeks),
    per_week: perWeek,
    muscle_group_frequency: muscleGroupFrequency,
  };
}

interface HistoryEntry {
  workout_id: string;
  workout_start_time: string;
  weight_kg?: number | null;
  reps?: number | null;
  set_type?: string | null;
  [key: string]: unknown;
}

interface Session {
  date: string;
  top_weight_kg: number | null;
  best_e1RM_kg: number | null;
  working_sets: number;
  session_tonnage_kg: number;
}

interface Trend {
  first_e1RM_kg: number | null;
  last_e1RM_kg: number | null;
  delta_kg: number;
  pct_change: number | null;
  peak_e1RM_kg: number | null;
}

/** Round to 1 decimal place — good enough precision for kg figures without noisy floats. */
function round1(n: number): number {
  return Math.round(n * 10) / 10;
}

/** Group working sets by session (workout_id), computing per-session top weight, best e1RM
 * (Epley), working-set count, and tonnage. Sessions are returned sorted ascending by date. */
function buildSessions(entries: HistoryEntry[]): Session[] {
  const workingEntries = entries.filter((entry) => isWorkingSet(entry));

  const byWorkout = new Map<string, HistoryEntry[]>();
  for (const entry of workingEntries) {
    const list = byWorkout.get(entry.workout_id);
    if (list) {
      list.push(entry);
    } else {
      byWorkout.set(entry.workout_id, [entry]);
    }
  }

  const sessions: Session[] = [];
  for (const sets of byWorkout.values()) {
    let topWeight: number | null = null;
    let bestE1RM: number | null = null;
    let tonnage = 0;

    for (const set of sets) {
      const weight = typeof set.weight_kg === "number" ? set.weight_kg : null;
      const reps = typeof set.reps === "number" ? set.reps : null;

      if (weight !== null && (topWeight === null || weight > topWeight)) {
        topWeight = weight;
      }
      if (weight !== null && reps !== null) {
        tonnage += weight * reps;
        const e1rm = epley1RM(weight, reps);
        if (e1rm > 0 && (bestE1RM === null || e1rm > bestE1RM)) {
          bestE1RM = e1rm;
        }
      }
    }

    sessions.push({
      date: sets[0].workout_start_time,
      top_weight_kg: topWeight,
      best_e1RM_kg: bestE1RM === null ? null : round1(bestE1RM),
      working_sets: sets.length,
      session_tonnage_kg: round1(tonnage),
    });
  }

  sessions.sort((a, b) => a.date.localeCompare(b.date));
  return sessions;
}

/** Trend across the sorted sessions' best_e1RM_kg: first vs. last session, and the window peak. */
function computeTrend(sessions: Session[]): Trend {
  if (sessions.length === 0) {
    return {
      first_e1RM_kg: null,
      last_e1RM_kg: null,
      delta_kg: 0,
      pct_change: null,
      peak_e1RM_kg: null,
    };
  }

  const first = sessions[0].best_e1RM_kg;
  const last = sessions[sessions.length - 1].best_e1RM_kg;

  let peak: number | null = null;
  for (const session of sessions) {
    if (
      session.best_e1RM_kg !== null &&
      (peak === null || session.best_e1RM_kg > peak)
    ) {
      peak = session.best_e1RM_kg;
    }
  }

  const delta = first !== null && last !== null ? round1(last - first) : 0;
  let pct: number | null;
  if (first !== null && last !== null && first !== 0) {
    pct = round1(((last - first) / first) * 100);
  } else if (first === last) {
    // Both null (no computable e1RM anywhere) or both exactly 0 — no change to report.
    pct = 0;
  } else {
    pct = null;
  }

  return {
    first_e1RM_kg: first,
    last_e1RM_kg: last,
    delta_kg: delta,
    pct_change: pct,
    peak_e1RM_kg: peak,
  };
}

export function registerAnalysisTools(
  server: McpServer,
  client: HevyClient,
): void {
  server.registerTool(
    "get-progressive-overload-report",
    {
      title: "Get progressive overload report",
      description:
        "Is exercise X progressing? Tracks top-set weight and estimated 1-rep max (e1RM) per " +
        "training session for a single exercise, plus an overall trend across the window. " +
        "Entries are per SET (not per workout); weights are in kilograms. Warmup sets are " +
        "excluded — only working sets (normal/failure/dropset) count toward sessions, top " +
        "weight, e1RM, and tonnage. e1RM uses the Epley formula (weight_kg * (1 + reps / 30)), " +
        "computed per set and the max kept per session. Find exerciseTemplateId via " +
        "list-exercise-templates or an existing workout's exercises.",
      inputSchema: {
        exerciseTemplateId: z
          .string()
          .describe(
            "Exercise template ID (find via list-exercise-templates or a workout's exercises)",
          ),
        weeks: z
          .number()
          .int()
          .min(1)
          .max(52)
          .default(12)
          .describe("Lookback window in weeks (1-52, default 12)"),
      },
    },
    ({ exerciseTemplateId, weeks }) =>
      respond(async () => {
        const { startIso, endIso } = weeksToWindow(weeks);
        const data = (await client.get(
          `/v1/exercise_history/${exerciseTemplateId}`,
          { start_date: startIso, end_date: endIso },
        )) as { exercise_history?: HistoryEntry[] };

        const entries = data.exercise_history ?? [];
        const sessions = buildSessions(entries);
        const trend = computeTrend(sessions);

        const result: Record<string, unknown> = {
          exercise_template_id: exerciseTemplateId,
          weeks,
          sessions,
          trend,
          coverage: {
            workouts_analyzed: sessions.length,
            window_start: startIso,
            earliest_workout_seen:
              sessions.length > 0 ? sessions[0].date : null,
            truncated: false,
          },
        };

        if (sessions.length === 0) {
          result.note = `No working sets found for exercise ${exerciseTemplateId} in the last ${weeks} week(s) (warmups don't count).`;
        }

        return result;
      }),
  );

  server.registerTool(
    "get-volume-by-muscle-group",
    {
      title: "Get volume by muscle group",
      description:
        "How many working sets / how much tonnage per muscle group per week? A volume-landmark " +
        "check across recent training. Counts working sets only (normal/failure/dropset) — " +
        "warmup sets are excluded. Tonnage is external weight_kg x reps only, summed per set " +
        "when both are present; bodyweight lifts (no weight_kg) still count as sets but " +
        "contribute 0 tonnage. Each exercise is attributed to its primary_muscle_group (fetched " +
        "per distinct exercise_template_id); exercises with no template mapping are bucketed " +
        "under 'unknown' rather than dropped. Weeks use ISO-8601 (Mon-Sun) labels. " +
        "weekly_avg_sets/weekly_avg_tonnage_kg are totals divided by the full requested `weeks` " +
        "window (not just weeks with data), so they're comparable to published volume " +
        "landmarks. If coverage.truncated is true, the workout history fetch hit its page cap " +
        "before reaching the full window, so the window may be under-covered.",
      inputSchema: {
        weeks: z
          .number()
          .int()
          .min(1)
          .max(52)
          .default(8)
          .describe("Lookback window in weeks (1-52, default 8)"),
      },
    },
    ({ weeks }) =>
      respond(async () => {
        const { startIso } = weeksToWindow(weeks);
        const { workouts, coverage } = await fetchWorkoutsSince(client, {
          startIso,
        });

        const templateIds = collectTemplateIds(workouts as Workout[]);
        const muscleMap = await buildPrimaryMuscleMap(client, templateIds);

        const byMuscleGroup = buildVolumeBuckets(
          workouts as Workout[],
          muscleMap,
        );
        const summaries = summarizeVolume(byMuscleGroup, weeks);

        return {
          weeks,
          by_muscle_group: summaries,
          coverage,
        };
      }),
  );

  server.registerTool(
    "get-training-frequency",
    {
      title: "Get training frequency",
      description:
        "How many sessions per week, and how often is each muscle group trained? Pages " +
        "`GET /v1/workouts` over a `weeks`-long window (default 8, 1-52). `sessions` per ISO-8601 " +
        "week (and `weekly_sessions_avg`) count DISTINCT workouts — a training session, not sets. " +
        "For each muscle group, `avg_days_per_week` counts DISTINCT calendar days on which at " +
        "least one working set (`normal`/`failure`/`dropset`; warmups excluded) targeted that " +
        "muscle's primary group — training that muscle twice in one day still counts as one day. " +
        "Each exercise is attributed to its primary_muscle_group (fetched per distinct " +
        "exercise_template_id); exercises with no template mapping are bucketed under 'unknown' " +
        "rather than dropped. All averages (`weekly_sessions_avg`, `avg_days_per_week`) are " +
        "totals divided by the full requested `weeks` window (not just weeks with data). " +
        "`muscle_group_frequency` is sorted most-trained first. If coverage.truncated is true, " +
        "the workout history fetch hit its page cap before reaching the full window, so the " +
        "window may be under-covered.",
      inputSchema: {
        weeks: z
          .number()
          .int()
          .min(1)
          .max(52)
          .default(8)
          .describe("Lookback window in weeks (1-52, default 8)"),
      },
    },
    ({ weeks }) =>
      respond(async () => {
        const { startIso } = weeksToWindow(weeks);
        const { workouts, coverage } = await fetchWorkoutsSince(client, {
          startIso,
        });

        const templateIds = collectTemplateIds(workouts as Workout[]);
        const muscleMap = await buildPrimaryMuscleMap(client, templateIds);

        const frequencyData = buildFrequencyData(
          workouts as Workout[],
          muscleMap,
        );
        const { weekly_sessions_avg, per_week, muscle_group_frequency } =
          summarizeFrequency(frequencyData, weeks);

        return {
          weeks,
          weekly_sessions_avg,
          per_week,
          muscle_group_frequency,
          coverage,
        };
      }),
  );
}
