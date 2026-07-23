import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import type { HevyClient } from "../client.js";
import { respond } from "../tool-helpers.js";

export function registerExerciseHistoryTools(
  server: McpServer,
  client: HevyClient,
): void {
  server.registerTool(
    "get-exercise-history",
    {
      title: "Get exercise history",
      description:
        "Get every logged set for a single exercise across all workouts — the key tool for " +
        "progression analysis (e.g. 'how has my bench press progressed?'). Returns " +
        "{ exercise_history: [...] }, one entry per set, with weight_kg, reps, and the workout " +
        "it was logged in. Find exerciseTemplateId via list-exercise-templates or an existing " +
        "workout's exercises. Optionally narrow the range with start_date/end_date (ISO 8601).",
      inputSchema: {
        exerciseTemplateId: z
          .string()
          .describe(
            "Exercise template ID (find it via list-exercise-templates or an existing workout's exercises)",
          ),
        start_date: z
          .string()
          .optional()
          .describe("Optional ISO 8601 start date to filter history from"),
        end_date: z
          .string()
          .optional()
          .describe("Optional ISO 8601 end date to filter history to"),
      },
    },
    ({ exerciseTemplateId, start_date, end_date }) =>
      respond(() =>
        client.get(`/v1/exercise_history/${exerciseTemplateId}`, {
          start_date,
          end_date,
        }),
      ),
  );
}
