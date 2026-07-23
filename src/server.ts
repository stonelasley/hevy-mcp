import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { HevyClient } from "./client.js";
import { registerAnalysisTools } from "./tools/analysis.js";
import { registerBodyMeasurementTools } from "./tools/body-measurements.js";
import { registerExerciseHistoryTools } from "./tools/exercise-history.js";
import { registerExerciseTemplateTools } from "./tools/exercise-templates.js";
import { registerRoutineFolderTools } from "./tools/routine-folders.js";
import { registerRoutineTools } from "./tools/routines.js";
import { registerUserTools } from "./tools/user.js";
import { registerWorkoutTools } from "./tools/workouts.js";

export const SERVER_VERSION = "0.1.0"; // keep in sync with package.json

export function createServer(client: HevyClient): McpServer {
  const server = new McpServer({
    name: "super-hevy-mcp",
    version: SERVER_VERSION,
  });
  registerUserTools(server, client);
  registerWorkoutTools(server, client);
  registerRoutineTools(server, client);
  registerExerciseTemplateTools(server, client);
  registerRoutineFolderTools(server, client);
  registerExerciseHistoryTools(server, client);
  registerBodyMeasurementTools(server, client);
  registerAnalysisTools(server, client);
  return server;
}
