import { trim } from "./trim.js";

export interface ToolResult {
  content: Array<{ type: "text"; text: string }>;
  isError?: boolean;
  [key: string]: unknown; // MCP SDK CallToolResult compatibility
}

/** Run a tool body: trim + JSON-serialize the result, or surface the
 * error message as an MCP tool error instead of crashing the server. */
export async function respond(fn: () => Promise<unknown>): Promise<ToolResult> {
  try {
    const data = await fn();
    return { content: [{ type: "text", text: JSON.stringify(trim(data)) }] };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return { content: [{ type: "text", text: message }], isError: true };
  }
}
