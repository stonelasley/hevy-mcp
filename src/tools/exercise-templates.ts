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

// exercise_type determines which metrics a set logged against this exercise
// can carry (e.g. duration-based exercises log time instead of reps).
const exerciseTypeSchema = z
  .enum([
    "weight_reps",
    "reps_only",
    "bodyweight_reps",
    "bodyweight_assisted_reps",
    "duration",
    "weight_duration",
    "distance_duration",
    "short_distance_weight",
  ])
  .describe(
    "How sets are measured for this exercise: weight_reps (barbell/dumbbell " +
      "style), reps_only, bodyweight_reps (e.g. pull-ups), " +
      "bodyweight_assisted_reps (e.g. assisted dips), duration (e.g. plank), " +
      "weight_duration (e.g. weighted carry), distance_duration (e.g. run), " +
      "or short_distance_weight (e.g. sled push)",
  );

const equipmentCategorySchema = z
  .enum([
    "none",
    "barbell",
    "dumbbell",
    "kettlebell",
    "machine",
    "plate",
    "resistance_band",
    "suspension",
    "other",
  ])
  .describe("Equipment required to perform the exercise");

const muscleGroupSchema = z
  .enum([
    "abdominals",
    "shoulders",
    "biceps",
    "triceps",
    "forearms",
    "quadriceps",
    "hamstrings",
    "calves",
    "glutes",
    "abductors",
    "adductors",
    "lats",
    "upper_back",
    "traps",
    "lower_back",
    "chest",
    "cardio",
    "neck",
    "full_body",
    "other",
  ])
  .describe("Muscle group targeted by the exercise");

export function registerExerciseTemplateTools(
  server: McpServer,
  client: HevyClient,
): void {
  server.registerTool(
    "list-exercise-templates",
    {
      title: "List exercise templates",
      description:
        "List exercise templates available on the account (Hevy's built-in exercise " +
        "library plus any custom exercises). Returns { items, total_fetched, has_more }. " +
        "Each item's id is the exercise_template_id required by create-workout and " +
        "create-routine to specify which exercise a set belongs to.",
      inputSchema: { limit: limitParam },
    },
    ({ limit }) =>
      respond(() =>
        client.paginate("/v1/exercise_templates", "exercise_templates", {
          limit,
        }),
      ),
  );

  server.registerTool(
    "get-exercise-template",
    {
      title: "Get exercise template",
      description:
        "Get a single exercise template's details (title, exercise type, primary/secondary " +
        "muscle groups, equipment category) by ID.",
      inputSchema: {
        exerciseTemplateId: z
          .string()
          .describe("The exercise template ID (from list-exercise-templates)"),
      },
    },
    ({ exerciseTemplateId }) =>
      respond(() => client.get(`/v1/exercise_templates/${exerciseTemplateId}`)),
  );

  server.registerTool(
    "create-exercise-template",
    {
      title: "Create exercise template",
      description:
        "Create a new custom exercise template. Use this when the exercise you need " +
        "isn't already in list-exercise-templates. The returned id can then be used as " +
        "the exercise_template_id in create-workout / create-routine.",
      inputSchema: {
        title: z.string().describe("The exercise title"),
        exercise_type: exerciseTypeSchema,
        equipment_category: equipmentCategorySchema,
        muscle_group: muscleGroupSchema.describe(
          "The primary muscle group targeted by the exercise",
        ),
        other_muscles: z
          .array(muscleGroupSchema)
          .optional()
          .describe("Secondary muscle groups also worked, if any"),
      },
    },
    (args) =>
      respond(() => client.post("/v1/exercise_templates", { exercise: args })),
  );
}
