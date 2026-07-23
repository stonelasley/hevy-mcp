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

export function registerRoutineFolderTools(
  server: McpServer,
  client: HevyClient,
): void {
  server.registerTool(
    "list-routine-folders",
    {
      title: "List routine folders",
      description:
        "List routine folders (used to organize saved routines). Returns " +
        "{ items, total_fetched, has_more }.",
      inputSchema: { limit: limitParam },
    },
    ({ limit }) =>
      respond(() =>
        client.paginate("/v1/routine_folders", "routine_folders", { limit }),
      ),
  );

  server.registerTool(
    "get-routine-folder",
    {
      title: "Get routine folder",
      description: "Get a single routine folder by ID.",
      inputSchema: {
        folderId: z.number().int().describe("The routine folder ID"),
      },
    },
    ({ folderId }) =>
      respond(() => client.get(`/v1/routine_folders/${folderId}`)),
  );

  server.registerTool(
    "create-routine-folder",
    {
      title: "Create routine folder",
      description:
        "Create a new routine folder. The new folder is created at index 0 " +
        "and existing folders are shifted down. Use the returned ID as " +
        "folder_id when creating routines.",
      inputSchema: { title: z.string().describe("Folder title") },
    },
    ({ title }) =>
      respond(() =>
        client.post("/v1/routine_folders", { routine_folder: { title } }),
      ),
  );
}
