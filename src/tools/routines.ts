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

// Routine sets carry rep_range targets instead of a logged rpe.
const routineSetSchema = z
  .object({
    type: z
      .enum(["warmup", "normal", "failure", "dropset"])
      .describe("Set type"),
    weight_kg: z
      .number()
      .nullable()
      .optional()
      .describe("Target weight in kilograms"),
    reps: z
      .number()
      .int()
      .nullable()
      .optional()
      .describe("Target reps (use rep_range for a range)"),
    distance_meters: z
      .number()
      .int()
      .nullable()
      .optional()
      .describe("Target distance in meters"),
    duration_seconds: z
      .number()
      .int()
      .nullable()
      .optional()
      .describe("Target duration in seconds"),
    custom_metric: z
      .number()
      .nullable()
      .optional()
      .describe("Custom metric (steps/floors)"),
    rep_range: z
      .object({
        start: z.number().int().describe("Lower bound of target reps"),
        end: z.number().int().describe("Upper bound of target reps"),
      })
      .nullable()
      .optional()
      .describe("Target rep range, e.g. { start: 6, end: 8 }"),
  })
  .strict();

const routineExerciseSchema = z.object({
  exercise_template_id: z.string().describe("Exercise template ID"),
  superset_id: z
    .number()
    .int()
    .nullable()
    .optional()
    .describe(
      "Superset group number; exercises sharing a number are supersetted. Omit if none.",
    ),
  rest_seconds: z
    .number()
    .int()
    .nullable()
    .optional()
    .describe("Rest between sets, in seconds"),
  notes: z
    .string()
    .nullable()
    .optional()
    .describe("Coaching notes for this exercise"),
  sets: z.array(routineSetSchema).min(1).describe("Prescribed sets in order"),
});

const routineCoreShape = {
  title: z.string().describe("Routine title"),
  notes: z.string().optional().describe("Routine notes"),
  exercises: z
    .array(routineExerciseSchema)
    .min(1)
    .describe("Exercises in order"),
};

export function registerRoutineTools(
  server: McpServer,
  client: HevyClient,
): void {
  server.registerTool(
    "list-routines",
    {
      title: "List routines",
      description:
        "List saved workout routines (training templates). Returns { items, total_fetched, has_more }.",
      inputSchema: { limit: limitParam },
    },
    ({ limit }) =>
      respond(() => client.paginate("/v1/routines", "routines", { limit })),
  );

  server.registerTool(
    "get-routine",
    {
      title: "Get routine",
      description:
        "Get a single routine's complete details (exercises, prescribed sets) by ID.",
      inputSchema: { routineId: z.string().describe("The routine ID (UUID)") },
    },
    ({ routineId }) => respond(() => client.get(`/v1/routines/${routineId}`)),
  );

  server.registerTool(
    "create-routine",
    {
      title: "Create routine",
      description:
        "Create a new workout routine. Weights in kilograms. Routine sets take rep_range " +
        "targets (not RPE). folder_id null puts it in the default My Routines folder.",
      inputSchema: {
        ...routineCoreShape,
        folder_id: z
          .number()
          .int()
          .nullable()
          .default(null)
          .describe(
            "Routine folder ID, or null for the default My Routines folder",
          ),
      },
    },
    (args) => respond(() => client.post("/v1/routines", { routine: args })),
  );

  server.registerTool(
    "update-routine",
    {
      title: "Update routine",
      description:
        "Replace an existing routine's contents by ID. Send the FULL routine (all exercises and " +
        "sets) — this overwrites, it does not merge. Fetch it with get-routine first. " +
        "Note: the folder cannot be changed via update.",
      inputSchema: {
        routineId: z.string().describe("The routine ID to update"),
        ...routineCoreShape,
      },
    },
    ({ routineId, ...routine }) =>
      respond(() => client.put(`/v1/routines/${routineId}`, { routine })),
  );
}
