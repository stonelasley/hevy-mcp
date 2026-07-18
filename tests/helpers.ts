import { vi } from "vitest";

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
