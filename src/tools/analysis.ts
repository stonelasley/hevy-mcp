import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { epley1RM, isWorkingSet, weeksToWindow } from "../analysis/index.js";
import type { HevyClient } from "../client.js";
import { respond } from "../tool-helpers.js";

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

  // PRs C and D add more server.registerTool(...) calls here (get-volume-by-muscle-group,
  // get-training-frequency).
}
