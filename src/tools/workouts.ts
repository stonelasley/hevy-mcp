import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import type { HevyClient } from "../client.js";
import { respond } from "../tool-helpers.js";

const limitParam = z
  .number()
  .int()
  .min(1)
  .max(100)
  .default(10)
  .describe("Maximum number of items to return (1-100, default 10)");

const rpeValues = [6, 7, 7.5, 8, 8.5, 9, 9.5, 10] as const;

const workoutSetSchema = z
  .object({
    type: z
      .enum(["warmup", "normal", "failure", "dropset"])
      .describe("Set type"),
    weight_kg: z.number().nullable().optional().describe("Weight in kilograms"),
    reps: z
      .number()
      .int()
      .nullable()
      .optional()
      .describe("Number of repetitions"),
    distance_meters: z
      .number()
      .int()
      .nullable()
      .optional()
      .describe("Distance in meters (cardio)"),
    duration_seconds: z
      .number()
      .int()
      .nullable()
      .optional()
      .describe("Duration in seconds (timed sets)"),
    custom_metric: z
      .number()
      .nullable()
      .optional()
      .describe("Custom metric (steps/floors for stair machine)"),
    rpe: z
      .union(
        rpeValues.map((v) => z.literal(v)) as [
          z.ZodLiteral<number>,
          z.ZodLiteral<number>,
          ...z.ZodLiteral<number>[],
        ],
      )
      .nullable()
      .optional()
      .describe(
        "Rating of Perceived Exertion — must be exactly 6, 7, 7.5, 8, 8.5, 9, 9.5, or 10",
      ),
  })
  .strict(); // rejects routine-only fields like rep_range with a clear error

const workoutExerciseSchema = z.object({
  exercise_template_id: z
    .string()
    .describe(
      "Exercise template ID (find it via an existing workout or exercise templates)",
    ),
  superset_id: z
    .number()
    .int()
    .nullable()
    .optional()
    .describe(
      "Superset group number; exercises sharing a number are supersetted. Omit if none.",
    ),
  notes: z.string().nullable().optional().describe("Notes on this exercise"),
  sets: z.array(workoutSetSchema).min(1).describe("Sets in order"),
});

const workoutBodyShape = {
  title: z.string().describe("Workout title"),
  description: z.string().nullable().optional().describe("Workout description"),
  start_time: z
    .string()
    .describe("ISO 8601 start time, e.g. 2026-07-17T12:00:00Z"),
  end_time: z.string().describe("ISO 8601 end time"),
  is_private: z
    .boolean()
    .default(false)
    .describe("Whether the workout is private"),
  exercises: z
    .array(workoutExerciseSchema)
    .min(1)
    .describe("Exercises in order"),
};

export function registerWorkoutTools(
  server: McpServer,
  client: HevyClient,
): void {
  server.registerTool(
    "list-workouts",
    {
      title: "List workouts",
      description:
        "List logged workouts, most recent first. Returns { items, total_fetched, has_more }. " +
        "Each item includes exercises and sets with IDs needed for update-workout.",
      inputSchema: { limit: limitParam },
    },
    ({ limit }) =>
      respond(() => client.paginate("/v1/workouts", "workouts", { limit })),
  );

  server.registerTool(
    "get-workout",
    {
      title: "Get workout",
      description:
        "Get a single workout's complete details (exercises, sets) by workout ID.",
      inputSchema: { workoutId: z.string().describe("The workout ID (UUID)") },
    },
    ({ workoutId }) => respond(() => client.get(`/v1/workouts/${workoutId}`)),
  );

  server.registerTool(
    "get-workout-count",
    {
      title: "Get workout count",
      description: "Get the total number of workouts logged on the account.",
    },
    () => respond(() => client.get("/v1/workouts/count")),
  );

  server.registerTool(
    "get-workout-events",
    {
      title: "Get workout events",
      description:
        "List workout change events (updates and deletes) since a given ISO 8601 date. " +
        "Useful for syncing: deleted events carry the removed workout's id.",
      inputSchema: {
        limit: limitParam,
        since: z
          .string()
          .default("1970-01-01T00:00:00Z")
          .describe(
            "ISO 8601 timestamp; only events after this moment are returned",
          ),
      },
    },
    ({ limit, since }) =>
      respond(() =>
        client.paginate("/v1/workouts/events", "events", {
          limit,
          query: { since },
        }),
      ),
  );

  server.registerTool(
    "create-workout",
    {
      title: "Log a workout",
      description:
        "Log a completed workout to Hevy. Weights are in kilograms. " +
        "Set types: warmup, normal, failure, dropset. RPE, if given, must be 6-10 in the allowed steps.",
      inputSchema: workoutBodyShape,
    },
    (args) => respond(() => client.post("/v1/workouts", { workout: args })),
  );

  server.registerTool(
    "update-workout",
    {
      title: "Update a workout",
      description:
        "Replace an existing workout's contents by ID. Send the FULL workout (all exercises and " +
        "sets) — this overwrites, it does not merge. Fetch it with get-workout first.",
      inputSchema: {
        workoutId: z.string().describe("The workout ID to update"),
        ...workoutBodyShape,
      },
    },
    ({ workoutId, ...workout }) =>
      respond(() => client.put(`/v1/workouts/${workoutId}`, { workout })),
  );
}
