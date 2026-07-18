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
}
