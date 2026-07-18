// End-to-end smoke test: spawns the built server over stdio and calls
// get-user-info with the real HEVY_API_KEY. Not run in CI.
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

if (!process.env.HEVY_API_KEY) {
  console.error("Set HEVY_API_KEY before running the smoke test.");
  process.exit(1);
}

const transport = new StdioClientTransport({
  command: process.execPath,
  args: ["dist/index.js"],
  env: { ...process.env },
});
const client = new Client({ name: "smoke", version: "0.0.0" });
await client.connect(transport);

const { tools } = await client.listTools();
console.log(`tools registered: ${tools.length}`);

const result = await client.callTool({ name: "get-user-info", arguments: {} });
console.log("get-user-info:", JSON.stringify(result, null, 2));

await client.close();
if (result.isError) {
  console.error("Smoke test FAILED");
  process.exit(1);
}
console.log("Smoke test OK");
