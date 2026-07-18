import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { HevyClient } from "../client.js";
import { respond } from "../tool-helpers.js";

export function registerUserTools(server: McpServer, client: HevyClient): void {
  server.registerTool(
    "get-user-info",
    {
      title: "Get user info",
      description:
        "Get the authenticated Hevy user's profile: id, display name, and public profile URL.",
    },
    () => respond(() => client.get("/v1/user/info")),
  );
}
