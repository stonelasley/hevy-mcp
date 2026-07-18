import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { vi } from "vitest";
import { HevyClient } from "../src/client.js";
import { createServer } from "../src/server.js";

/** Returns a fetch stub. The handler receives the parsed URL and RequestInit
 * and returns { status, body }; return undefined for a 404. */
export function stubFetch(
  handler: (
    url: URL,
    init?: RequestInit,
  ) => { status?: number; body?: unknown } | undefined,
): typeof fetch {
  return vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
    const url = input instanceof URL ? input : new URL(String(input));
    const result = handler(url, init) ?? {
      status: 404,
      body: { error: "not stubbed" },
    };
    return new Response(JSON.stringify(result.body ?? null), {
      status: result.status ?? 200,
      headers: { "content-type": "application/json" },
    });
  }) as unknown as typeof fetch;
}

/** Spin up the real server with a stubbed HTTP layer and return a connected
 * in-memory MCP client. */
export async function connectTestClient(
  fetchFn: typeof fetch,
): Promise<Client> {
  const hevy = new HevyClient({ apiKey: "test-key", fetchFn });
  const server = createServer(hevy);
  const [clientTransport, serverTransport] =
    InMemoryTransport.createLinkedPair();
  const client = new Client({ name: "test-client", version: "0.0.0" });
  await Promise.all([
    server.connect(serverTransport),
    client.connect(clientTransport),
  ]);
  return client;
}

/** Extract the text payload from a callTool result. */
export function resultText(result: Record<string, unknown>): string {
  const content = result.content as Array<{ type: string; text: string }>;
  return content[0]?.text ?? "";
}
