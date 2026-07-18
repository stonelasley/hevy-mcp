# super-hevy-mcp Tier 1 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build v0.1 of `super-hevy-mcp` — a TypeScript stdio MCP server exposing the Hevy API's tier-1 surface (user info, workouts, routines: 11 tools) — publishable to npm.

**Architecture:** Layered: `HevyClient` (fetch wrapper: auth, auto-pagination, error mapping) knows nothing about MCP; tool files (`tools/*.ts`) know nothing about HTTP and each export a `register*(server, client)` function; a `respond()` helper runs every tool handler, trims the response (`trim.ts`), and converts failures to MCP tool errors. `server.ts` wires tools onto an `McpServer`; `index.ts` is the bin entry over stdio.

**Tech Stack:** TypeScript (strict, ESM, Node ≥20), `@modelcontextprotocol/sdk` ^1.x, `zod` ^3, `tsup` (build), `vitest` (tests), `biome` (lint/format).

**Spec:** `docs/superpowers/specs/2026-07-18-super-hevy-mcp-design.md`. Vendored API reference: `docs/hevy-openapi.json`.

## Global Constraints

- npm package name: `super-hevy-mcp`, version `0.1.0`, bin `super-hevy-mcp` → `dist/index.js`
- Node ≥ 20, `"type": "module"` (ESM only), TypeScript `strict: true`
- Runtime dependencies: ONLY `@modelcontextprotocol/sdk` and `zod`
- Transport: stdio only
- Tool names: kebab-case exactly as listed in the spec (`get-user-info`, `list-workouts`, …)
- Hevy base URL `https://api.hevyapp.com`; auth via `api-key` header from `HEVY_API_KEY` env var
- Hevy caps `pageSize` at 10 — list tools expose a single `limit` param (default 10, max 100) and the client auto-paginates with `pageSize=10` internally
- Set types enum: `warmup | normal | failure | dropset`. RPE enum (workout sets only): `6, 7, 7.5, 8, 8.5, 9, 9.5, 10`. Routine sets have `rep_range` instead of `rpe`.
- All tool responses: trimmed JSON (nulls/empty strings dropped recursively, unknown fields pass through) as a single text content block
- Never log to stdout in server code (stdio transport uses it) — errors go to stderr
- All source imports use `.js` extensions (NodeNext module resolution)

---

### Task 1: Project Scaffold

**Files:**
- Create: `package.json`, `tsconfig.json`, `tsup.config.ts`, `biome.json`, `.gitignore`

**Interfaces:**
- Consumes: nothing
- Produces: a repo where `npm test`, `npm run lint`, `npm run typecheck`, `npm run build` all succeed (no source yet)

- [ ] **Step 1: Write config files**

`package.json`:

```json
{
  "name": "super-hevy-mcp",
  "version": "0.1.0",
  "description": "MCP server for the Hevy workout tracking API — full API coverage, tuned for serious lifters",
  "type": "module",
  "bin": { "super-hevy-mcp": "dist/index.js" },
  "files": ["dist"],
  "engines": { "node": ">=20" },
  "keywords": ["mcp", "modelcontextprotocol", "hevy", "workout", "bodybuilding", "fitness"],
  "license": "MIT",
  "scripts": {
    "build": "tsup",
    "test": "vitest run --passWithNoTests",
    "typecheck": "tsc --noEmit",
    "lint": "biome check src tests scripts",
    "format": "biome format --write src tests scripts",
    "smoke": "npm run build && node scripts/smoke.mjs"
  },
  "dependencies": {
    "@modelcontextprotocol/sdk": "^1.12.0",
    "zod": "^3.24.0"
  },
  "devDependencies": {
    "@biomejs/biome": "^1.9.4",
    "@types/node": "^20.14.0",
    "tsup": "^8.0.0",
    "typescript": "^5.5.0",
    "vitest": "^3.0.0"
  }
}
```

`tsconfig.json`:

```json
{
  "compilerOptions": {
    "target": "ES2022",
    "module": "NodeNext",
    "moduleResolution": "NodeNext",
    "strict": true,
    "skipLibCheck": true,
    "noEmit": true,
    "types": ["node"]
  },
  "include": ["src", "tests"]
}
```

`tsup.config.ts`:

```ts
import { defineConfig } from "tsup";

export default defineConfig({
  entry: ["src/index.ts"],
  format: "esm",
  target: "node20",
  clean: true,
  banner: { js: "#!/usr/bin/env node" },
});
```

`biome.json`:

```json
{
  "$schema": "https://biomejs.dev/schemas/1.9.4/schema.json",
  "files": { "ignore": ["dist", "docs"] },
  "formatter": { "enabled": true, "indentStyle": "space" },
  "linter": { "enabled": true, "rules": { "recommended": true } }
}
```

`.gitignore`:

```
node_modules/
dist/
```

- [ ] **Step 2: Install and create placeholder entry**

Create `src/index.ts` containing only:

```ts
// Entry point — wired up in Task 6.
```

Run: `npm install`
Expected: lockfile created, no errors.

- [ ] **Step 3: Verify all scripts pass**

Run: `npm test && npm run typecheck && npm run lint && npm run build`
Expected: vitest passes with no tests; tsc clean; biome clean; tsup emits `dist/index.js`.

- [ ] **Step 4: Commit**

```bash
git add -A
git commit -m "chore: scaffold TypeScript project (tsup, vitest, biome)"
```

---

### Task 2: Config Loader

**Files:**
- Create: `src/config.ts`
- Test: `tests/config.test.ts`

**Interfaces:**
- Consumes: nothing
- Produces: `interface Config { apiKey: string }`, `function loadConfig(env?: NodeJS.ProcessEnv): Config` — throws `Error` with setup instructions when `HEVY_API_KEY` is missing/empty

- [ ] **Step 1: Write the failing tests**

`tests/config.test.ts`:

```ts
import { describe, expect, it } from "vitest";
import { loadConfig } from "../src/config.js";

describe("loadConfig", () => {
  it("returns the api key when HEVY_API_KEY is set", () => {
    expect(loadConfig({ HEVY_API_KEY: "abc-123" })).toEqual({ apiKey: "abc-123" });
  });

  it("throws with setup instructions when HEVY_API_KEY is missing", () => {
    expect(() => loadConfig({})).toThrow(/HEVY_API_KEY/);
    expect(() => loadConfig({})).toThrow(/hevy\.com/);
  });

  it("throws when HEVY_API_KEY is empty", () => {
    expect(() => loadConfig({ HEVY_API_KEY: "" })).toThrow(/HEVY_API_KEY/);
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run tests/config.test.ts`
Expected: FAIL — cannot find module `../src/config.js`

- [ ] **Step 3: Implement**

`src/config.ts`:

```ts
export interface Config {
  apiKey: string;
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const apiKey = env.HEVY_API_KEY;
  if (!apiKey) {
    throw new Error(
      [
        "HEVY_API_KEY environment variable is not set.",
        "Get your API key at https://hevy.com/settings?developer (requires Hevy Pro),",
        'then add it to your MCP client config, e.g. "env": { "HEVY_API_KEY": "<your key>" }.',
      ].join("\n"),
    );
  }
  return { apiKey };
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run tests/config.test.ts`
Expected: 3 passing

- [ ] **Step 5: Commit**

```bash
git add src/config.ts tests/config.test.ts
git commit -m "feat: config loader reading HEVY_API_KEY with actionable error"
```

---

### Task 3: HevyClient — requests, auth, error mapping

**Files:**
- Create: `src/client.ts`
- Create: `tests/helpers.ts`
- Test: `tests/client.test.ts`

**Interfaces:**
- Consumes: nothing
- Produces:
  - `class HevyApiError extends Error { status: number }`
  - `interface HevyClientOptions { apiKey: string; baseUrl?: string; fetchFn?: typeof fetch }`
  - `class HevyClient { get(path, query?): Promise<unknown>; post(path, body): Promise<unknown>; put(path, body): Promise<unknown> }`
  - Test helper: `stubFetch(handler: (url: URL, init?: RequestInit) => { status?: number; body?: unknown } | undefined): typeof fetch`

- [ ] **Step 1: Write the test fetch stub**

`tests/helpers.ts`:

```ts
import { vi } from "vitest";

/** Returns a fetch stub. The handler receives the parsed URL and RequestInit
 * and returns { status, body }; return undefined for a 404. */
export function stubFetch(
  handler: (url: URL, init?: RequestInit) => { status?: number; body?: unknown } | undefined,
): typeof fetch {
  return vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
    const url = input instanceof URL ? input : new URL(String(input));
    const result = handler(url, init) ?? { status: 404, body: { error: "not stubbed" } };
    return new Response(JSON.stringify(result.body ?? null), {
      status: result.status ?? 200,
      headers: { "content-type": "application/json" },
    });
  }) as unknown as typeof fetch;
}
```

- [ ] **Step 2: Write the failing tests**

`tests/client.test.ts`:

```ts
import { describe, expect, it } from "vitest";
import { HevyApiError, HevyClient } from "../src/client.js";
import { stubFetch } from "./helpers.js";

function makeClient(fetchFn: typeof fetch) {
  return new HevyClient({ apiKey: "test-key", fetchFn });
}

describe("HevyClient requests", () => {
  it("GETs from the Hevy base URL with the api-key header", async () => {
    let seen: { url?: URL; init?: RequestInit } = {};
    const client = makeClient(
      stubFetch((url, init) => {
        seen = { url, init };
        return { body: { data: { id: "u1" } } };
      }),
    );
    const result = await client.get("/v1/user/info");
    expect(seen.url?.origin).toBe("https://api.hevyapp.com");
    expect(seen.url?.pathname).toBe("/v1/user/info");
    expect(new Headers(seen.init?.headers).get("api-key")).toBe("test-key");
    expect(result).toEqual({ data: { id: "u1" } });
  });

  it("serializes query params, omitting undefined", async () => {
    let seen: URL | undefined;
    const client = makeClient(
      stubFetch((url) => {
        seen = url;
        return { body: {} };
      }),
    );
    await client.get("/v1/workouts", { page: 2, pageSize: 10, since: undefined });
    expect(seen?.searchParams.get("page")).toBe("2");
    expect(seen?.searchParams.get("pageSize")).toBe("10");
    expect(seen?.searchParams.has("since")).toBe(false);
  });

  it("POSTs a JSON body with content-type header", async () => {
    let seen: RequestInit | undefined;
    const client = makeClient(
      stubFetch((_url, init) => {
        seen = init;
        return { status: 201, body: { id: "w1" } };
      }),
    );
    await client.post("/v1/workouts", { workout: { title: "Legs" } });
    expect(seen?.method).toBe("POST");
    expect(new Headers(seen?.headers).get("content-type")).toBe("application/json");
    expect(JSON.parse(String(seen?.body))).toEqual({ workout: { title: "Legs" } });
  });
});

describe("HevyClient error mapping", () => {
  async function errorFor(status: number, body: unknown = {}) {
    const client = makeClient(stubFetch(() => ({ status, body })));
    try {
      await client.get("/v1/workouts/abc");
      throw new Error("expected HevyApiError");
    } catch (err) {
      return err as HevyApiError;
    }
  }

  it("maps 401 to an API key message", async () => {
    const err = await errorFor(401);
    expect(err).toBeInstanceOf(HevyApiError);
    expect(err.status).toBe(401);
    expect(err.message).toMatch(/HEVY_API_KEY/);
  });

  it("maps 403 to a Hevy Pro message", async () => {
    expect((await errorFor(403)).message).toMatch(/Hevy Pro/);
  });

  it("maps 404 to a not-found message naming the path", async () => {
    expect((await errorFor(404)).message).toMatch(/\/v1\/workouts\/abc/);
  });

  it("maps 429 to a rate-limit message", async () => {
    expect((await errorFor(429)).message).toMatch(/[Rr]ate limit/);
  });

  it("includes the response detail on 400", async () => {
    const err = await errorFor(400, { error: "reps must be a positive integer" });
    expect(err.message).toMatch(/reps must be a positive integer/);
  });

  it("includes the response detail on 409", async () => {
    const err = await errorFor(409, { error: "measurement already exists" });
    expect(err.message).toMatch(/measurement already exists/);
  });
});
```

- [ ] **Step 3: Run tests to verify they fail**

Run: `npx vitest run tests/client.test.ts`
Expected: FAIL — cannot find module `../src/client.js`

- [ ] **Step 4: Implement**

`src/client.ts`:

```ts
const BASE_URL = "https://api.hevyapp.com";

export class HevyApiError extends Error {
  readonly status: number;

  constructor(message: string, status: number) {
    super(message);
    this.name = "HevyApiError";
    this.status = status;
  }
}

export interface HevyClientOptions {
  apiKey: string;
  baseUrl?: string;
  fetchFn?: typeof fetch;
}

export type Query = Record<string, string | number | undefined>;

export class HevyClient {
  private readonly apiKey: string;
  private readonly baseUrl: string;
  private readonly fetchFn: typeof fetch;

  constructor(options: HevyClientOptions) {
    this.apiKey = options.apiKey;
    this.baseUrl = options.baseUrl ?? BASE_URL;
    this.fetchFn = options.fetchFn ?? fetch;
  }

  get(path: string, query?: Query): Promise<unknown> {
    return this.request("GET", path, { query });
  }

  post(path: string, body: unknown): Promise<unknown> {
    return this.request("POST", path, { body });
  }

  put(path: string, body: unknown): Promise<unknown> {
    return this.request("PUT", path, { body });
  }

  private async request(
    method: string,
    path: string,
    opts: { query?: Query; body?: unknown },
  ): Promise<unknown> {
    const url = new URL(path, this.baseUrl);
    for (const [key, value] of Object.entries(opts.query ?? {})) {
      if (value !== undefined) url.searchParams.set(key, String(value));
    }
    const hasBody = opts.body !== undefined;
    const response = await this.fetchFn(url, {
      method,
      headers: {
        "api-key": this.apiKey,
        ...(hasBody ? { "content-type": "application/json" } : {}),
      },
      body: hasBody ? JSON.stringify(opts.body) : undefined,
    });
    if (!response.ok) {
      throw await this.toError(response, method, path);
    }
    if (response.status === 204) return null;
    return response.json();
  }

  private async toError(response: Response, method: string, path: string): Promise<HevyApiError> {
    const detail = await response.text().catch(() => "");
    const known: Record<number, string> = {
      401: "Invalid or missing HEVY_API_KEY",
      403: "This endpoint requires Hevy Pro",
      404: `Not found: ${method} ${path}`,
      429: "Rate limited by Hevy — retry shortly",
    };
    let message = known[response.status] ?? `Hevy API error ${response.status} on ${method} ${path}`;
    if ((response.status === 400 || response.status === 409) && detail) {
      message = `Hevy rejected the request (${response.status}): ${detail}`;
    }
    return new HevyApiError(message, response.status);
  }
}
```

- [ ] **Step 5: Run tests to verify they pass**

Run: `npx vitest run tests/client.test.ts`
Expected: 9 passing

- [ ] **Step 6: Commit**

```bash
git add src/client.ts tests/client.test.ts tests/helpers.ts
git commit -m "feat: HevyClient with auth header and actionable error mapping"
```

---

### Task 4: HevyClient — auto-pagination

**Files:**
- Modify: `src/client.ts` (add `paginate` method and `PaginatedResult`)
- Test: `tests/paginate.test.ts`

**Interfaces:**
- Consumes: `HevyClient.get` from Task 3
- Produces: `interface PaginatedResult<T> { items: T[]; total_fetched: number; has_more: boolean }`, `HevyClient.paginate<T>(path: string, itemsKey: string, opts: { limit: number; query?: Query }): Promise<PaginatedResult<T>>`

Hevy list endpoints return `{ page, page_count, <itemsKey>: [...] }` and cap `pageSize` at 10. `paginate` always requests `pageSize=10` (mixing page sizes would corrupt page numbering) and slices the final page to `limit`.

- [ ] **Step 1: Write the failing tests**

`tests/paginate.test.ts`:

```ts
import { describe, expect, it } from "vitest";
import { HevyClient } from "../src/client.js";
import { stubFetch } from "./helpers.js";

/** Fake dataset of n workouts served in pages of 10. */
function pagedFetch(total: number, capture?: URL[]) {
  const all = Array.from({ length: total }, (_, i) => ({ id: `w${i + 1}` }));
  const pageCount = Math.max(1, Math.ceil(total / 10));
  return stubFetch((url) => {
    capture?.push(url);
    const page = Number(url.searchParams.get("page") ?? "1");
    return {
      body: {
        page,
        page_count: pageCount,
        workouts: all.slice((page - 1) * 10, page * 10),
      },
    };
  });
}

describe("HevyClient.paginate", () => {
  it("returns everything when fewer items than limit exist", async () => {
    const client = new HevyClient({ apiKey: "k", fetchFn: pagedFetch(7) });
    const result = await client.paginate("/v1/workouts", "workouts", { limit: 30 });
    expect(result.items).toHaveLength(7);
    expect(result.total_fetched).toBe(7);
    expect(result.has_more).toBe(false);
  });

  it("fetches multiple pages with pageSize=10 up to limit", async () => {
    const urls: URL[] = [];
    const client = new HevyClient({ apiKey: "k", fetchFn: pagedFetch(35, urls) });
    const result = await client.paginate("/v1/workouts", "workouts", { limit: 30 });
    expect(result.items).toHaveLength(30);
    expect(result.items[0]).toEqual({ id: "w1" });
    expect(result.items[29]).toEqual({ id: "w30" });
    expect(result.has_more).toBe(true);
    expect(urls).toHaveLength(3);
    expect(urls.every((u) => u.searchParams.get("pageSize") === "10")).toBe(true);
  });

  it("slices a partial final page and reports has_more", async () => {
    const client = new HevyClient({ apiKey: "k", fetchFn: pagedFetch(20) });
    const result = await client.paginate("/v1/workouts", "workouts", { limit: 15 });
    expect(result.items).toHaveLength(15);
    expect(result.items[14]).toEqual({ id: "w15" });
    expect(result.has_more).toBe(true);
  });

  it("forwards extra query params on every page request", async () => {
    const urls: URL[] = [];
    const client = new HevyClient({ apiKey: "k", fetchFn: pagedFetch(12, urls) });
    await client.paginate("/v1/workouts", "workouts", {
      limit: 12,
      query: { since: "2024-01-01T00:00:00Z" },
    });
    expect(urls.every((u) => u.searchParams.get("since") === "2024-01-01T00:00:00Z")).toBe(true);
  });

  it("handles an empty account", async () => {
    const client = new HevyClient({ apiKey: "k", fetchFn: pagedFetch(0) });
    const result = await client.paginate("/v1/workouts", "workouts", { limit: 10 });
    expect(result).toEqual({ items: [], total_fetched: 0, has_more: false });
  });
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run tests/paginate.test.ts`
Expected: FAIL — `client.paginate is not a function`

- [ ] **Step 3: Implement**

Add to `src/client.ts` (inside `HevyClient`, plus the exported interface):

```ts
export interface PaginatedResult<T> {
  items: T[];
  total_fetched: number;
  has_more: boolean;
}
```

```ts
  /** Fetch up to `limit` items from a paged Hevy list endpoint.
   * Always requests pageSize=10 (the API max); mixing page sizes would
   * corrupt page numbering. */
  async paginate<T>(
    path: string,
    itemsKey: string,
    opts: { limit: number; query?: Query },
  ): Promise<PaginatedResult<T>> {
    const items: T[] = [];
    let page = 1;
    let pageCount = 1;
    let truncatedLastPage = false;
    while (items.length < opts.limit && page <= pageCount) {
      const data = (await this.get(path, { ...opts.query, page, pageSize: 10 })) as Record<
        string,
        unknown
      >;
      pageCount = typeof data.page_count === "number" ? data.page_count : page;
      const pageItems = (data[itemsKey] as T[] | undefined) ?? [];
      if (pageItems.length === 0) break;
      const remaining = opts.limit - items.length;
      items.push(...pageItems.slice(0, remaining));
      truncatedLastPage = pageItems.length > remaining;
      page += 1;
    }
    return {
      items,
      total_fetched: items.length,
      has_more: truncatedLastPage || page <= pageCount,
    };
  }
```

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx vitest run tests/paginate.test.ts`
Expected: 5 passing

- [ ] **Step 5: Commit**

```bash
git add src/client.ts tests/paginate.test.ts
git commit -m "feat: auto-pagination over Hevy's pageSize=10 cap"
```

---

### Task 5: Response Trimming + Tool Response Helper

**Files:**
- Create: `src/trim.ts`, `src/tool-helpers.ts`
- Test: `tests/trim.test.ts`, `tests/tool-helpers.test.ts`

**Interfaces:**
- Consumes: nothing (helpers are standalone)
- Produces:
  - `function trim(value: unknown): unknown` — recursively drops `null`, `undefined`, and `""` object fields; arrays preserved; unknown fields pass through
  - `type ToolResult = { content: Array<{ type: "text"; text: string }>; isError?: boolean }`
  - `async function respond(fn: () => Promise<unknown>): Promise<ToolResult>` — runs `fn`, returns trimmed JSON text on success; on throw returns `{ isError: true }` with the error message

- [ ] **Step 1: Write the failing tests**

`tests/trim.test.ts`:

```ts
import { describe, expect, it } from "vitest";
import { trim } from "../src/trim.js";

describe("trim", () => {
  it("drops null, undefined, and empty-string fields recursively", () => {
    const workout = {
      id: "w1",
      title: "Push Day",
      description: null,
      exercises: [
        {
          title: "Bench Press (Barbell)",
          notes: "",
          supersets_id: null,
          sets: [
            { index: 0, type: "normal", weight_kg: 100, reps: 8, rpe: null, distance_meters: null },
          ],
        },
      ],
    };
    expect(trim(workout)).toEqual({
      id: "w1",
      title: "Push Day",
      exercises: [
        {
          title: "Bench Press (Barbell)",
          sets: [{ index: 0, type: "normal", weight_kg: 100, reps: 8 }],
        },
      ],
    });
  });

  it("passes unknown fields through untouched", () => {
    expect(trim({ some_future_field: "kept", nested: { also_kept: 1 } })).toEqual({
      some_future_field: "kept",
      nested: { also_kept: 1 },
    });
  });

  it("keeps zero and false", () => {
    expect(trim({ count: 0, is_private: false })).toEqual({ count: 0, is_private: false });
  });

  it("returns primitives as-is", () => {
    expect(trim("x")).toBe("x");
    expect(trim(42)).toBe(42);
    expect(trim(null)).toBe(null);
  });
});
```

`tests/tool-helpers.test.ts`:

```ts
import { describe, expect, it } from "vitest";
import { respond } from "../src/tool-helpers.js";

describe("respond", () => {
  it("returns trimmed JSON text on success", async () => {
    const result = await respond(async () => ({ id: "w1", description: null }));
    expect(result.isError).toBeUndefined();
    expect(result.content).toEqual([{ type: "text", text: '{"id":"w1"}' }]);
  });

  it("returns an error result when the function throws", async () => {
    const result = await respond(async () => {
      throw new Error("Invalid or missing HEVY_API_KEY");
    });
    expect(result.isError).toBe(true);
    expect(result.content[0]?.text).toBe("Invalid or missing HEVY_API_KEY");
  });
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run tests/trim.test.ts tests/tool-helpers.test.ts`
Expected: FAIL — modules not found

- [ ] **Step 3: Implement**

`src/trim.ts`:

```ts
/** Recursively drop null, undefined, and empty-string object fields.
 * Arrays are preserved (mapped); unknown fields pass through so Hevy API
 * additions appear rather than vanish. */
export function trim(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map(trim);
  }
  if (value !== null && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [key, entry] of Object.entries(value)) {
      if (entry === null || entry === undefined || entry === "") continue;
      out[key] = trim(entry);
    }
    return out;
  }
  return value;
}
```

`src/tool-helpers.ts`:

```ts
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
```

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx vitest run tests/trim.test.ts tests/tool-helpers.test.ts`
Expected: 6 passing

- [ ] **Step 5: Commit**

```bash
git add src/trim.ts src/tool-helpers.ts tests/trim.test.ts tests/tool-helpers.test.ts
git commit -m "feat: response trimming and shared tool respond() helper"
```

---

### Task 6: Server Wiring + get-user-info + Entry Point

**Files:**
- Create: `src/tools/user.ts`, `src/server.ts`
- Modify: `src/index.ts` (replace placeholder), `tests/helpers.ts` (add `connectTestClient`)
- Test: `tests/user.test.ts`

**Interfaces:**
- Consumes: `HevyClient` (Task 3), `respond` (Task 5), `loadConfig` (Task 2)
- Produces:
  - `function registerUserTools(server: McpServer, client: HevyClient): void` — registers `get-user-info`
  - `function createServer(client: HevyClient): McpServer` in `src/server.ts` — later tasks add their `register*` calls here
  - Test helper `connectTestClient(fetchFn: typeof fetch): Promise<Client>` — in-memory MCP client connected to a full server whose HTTP layer is the given stub
  - Runnable stdio server: `node dist/index.js`

- [ ] **Step 1: Add the integration test helper**

Append to `tests/helpers.ts`:

```ts
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { HevyClient } from "../src/client.js";
import { createServer } from "../src/server.js";

/** Spin up the real server with a stubbed HTTP layer and return a connected
 * in-memory MCP client. */
export async function connectTestClient(fetchFn: typeof fetch): Promise<Client> {
  const hevy = new HevyClient({ apiKey: "test-key", fetchFn });
  const server = createServer(hevy);
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: "test-client", version: "0.0.0" });
  await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);
  return client;
}

/** Extract the text payload from a callTool result. */
export function resultText(result: { content?: unknown }): string {
  const content = result.content as Array<{ type: string; text: string }>;
  return content[0]?.text ?? "";
}
```

- [ ] **Step 2: Write the failing test**

`tests/user.test.ts`:

```ts
import { describe, expect, it } from "vitest";
import { connectTestClient, resultText, stubFetch } from "./helpers.js";

describe("get-user-info", () => {
  it("is listed and returns trimmed user info", async () => {
    const client = await connectTestClient(
      stubFetch((url) => {
        if (url.pathname === "/v1/user/info") {
          return { body: { data: { id: "u1", name: "Stone", url: null } } };
        }
        return undefined;
      }),
    );
    const { tools } = await client.listTools();
    expect(tools.map((t) => t.name)).toContain("get-user-info");

    const result = await client.callTool({ name: "get-user-info", arguments: {} });
    expect(JSON.parse(resultText(result))).toEqual({ data: { id: "u1", name: "Stone" } });
  });

  it("surfaces API errors as tool errors", async () => {
    const client = await connectTestClient(stubFetch(() => ({ status: 401, body: {} })));
    const result = await client.callTool({ name: "get-user-info", arguments: {} });
    expect(result.isError).toBe(true);
    expect(resultText(result)).toMatch(/HEVY_API_KEY/);
  });
});
```

- [ ] **Step 3: Run test to verify it fails**

Run: `npx vitest run tests/user.test.ts`
Expected: FAIL — cannot find module `../src/server.js`

- [ ] **Step 4: Implement**

`src/tools/user.ts`:

```ts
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
```

`src/server.ts`:

```ts
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { HevyClient } from "./client.js";
import { registerUserTools } from "./tools/user.js";

export const SERVER_VERSION = "0.1.0"; // keep in sync with package.json

export function createServer(client: HevyClient): McpServer {
  const server = new McpServer({ name: "super-hevy-mcp", version: SERVER_VERSION });
  registerUserTools(server, client);
  return server;
}
```

`src/index.ts` (replace placeholder):

```ts
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { HevyClient } from "./client.js";
import { loadConfig } from "./config.js";
import { createServer } from "./server.js";

async function main(): Promise<void> {
  const config = loadConfig();
  const client = new HevyClient({ apiKey: config.apiKey });
  const server = createServer(client);
  await server.connect(new StdioServerTransport());
}

main().catch((err: unknown) => {
  console.error(err instanceof Error ? err.message : String(err));
  process.exit(1);
});
```

- [ ] **Step 5: Run tests, typecheck, and build**

Run: `npx vitest run && npm run typecheck && npm run build`
Expected: all tests pass; tsc clean; `dist/index.js` built.

- [ ] **Step 6: Verify the binary fails fast without a key**

Run (bash): `HEVY_API_KEY= node dist/index.js; echo "exit: $?"`
Expected: stderr shows the HEVY_API_KEY setup message; exit code 1.

- [ ] **Step 7: Commit**

```bash
git add -A
git commit -m "feat: MCP server wiring, stdio entry point, get-user-info tool"
```

---

### Task 7: Workout Read Tools

**Files:**
- Create: `src/tools/workouts.ts`
- Modify: `src/server.ts` (register workout tools)
- Test: `tests/workouts-read.test.ts`

**Interfaces:**
- Consumes: `HevyClient.get/paginate`, `respond`, `createServer` registration pattern
- Produces: `function registerWorkoutTools(server: McpServer, client: HevyClient): void` — this task registers `list-workouts`, `get-workout`, `get-workout-count`, `get-workout-events`; Task 8 adds the write tools to the same function

- [ ] **Step 1: Write the failing tests**

`tests/workouts-read.test.ts`:

```ts
import { describe, expect, it } from "vitest";
import { connectTestClient, resultText, stubFetch } from "./helpers.js";

const sampleWorkout = {
  id: "w1",
  title: "Push Day",
  routine_id: null,
  start_time: "2026-07-17T10:00:00Z",
  end_time: "2026-07-17T11:00:00Z",
  exercises: [],
};

describe("workout read tools", () => {
  it("registers all four read tools", async () => {
    const client = await connectTestClient(stubFetch(() => undefined));
    const { tools } = await client.listTools();
    const names = tools.map((t) => t.name);
    for (const name of ["list-workouts", "get-workout", "get-workout-count", "get-workout-events"]) {
      expect(names).toContain(name);
    }
  });

  it("list-workouts paginates and returns trimmed items", async () => {
    const urls: URL[] = [];
    const client = await connectTestClient(
      stubFetch((url) => {
        urls.push(url);
        if (url.pathname === "/v1/workouts") {
          return { body: { page: 1, page_count: 1, workouts: [sampleWorkout] } };
        }
        return undefined;
      }),
    );
    const result = await client.callTool({ name: "list-workouts", arguments: { limit: 25 } });
    const parsed = JSON.parse(resultText(result));
    expect(parsed.items[0]).toEqual({
      id: "w1",
      title: "Push Day",
      start_time: "2026-07-17T10:00:00Z",
      end_time: "2026-07-17T11:00:00Z",
      exercises: [],
    });
    expect(parsed.has_more).toBe(false);
    expect(urls[0]?.searchParams.get("pageSize")).toBe("10");
  });

  it("list-workouts defaults limit to 10", async () => {
    const client = await connectTestClient(
      stubFetch((url) =>
        url.pathname === "/v1/workouts"
          ? { body: { page: 1, page_count: 1, workouts: [] } }
          : undefined,
      ),
    );
    const result = await client.callTool({ name: "list-workouts", arguments: {} });
    expect(JSON.parse(resultText(result)).items).toEqual([]);
  });

  it("get-workout fetches by id", async () => {
    const client = await connectTestClient(
      stubFetch((url) =>
        url.pathname === "/v1/workouts/w1" ? { body: sampleWorkout } : undefined,
      ),
    );
    const result = await client.callTool({ name: "get-workout", arguments: { workoutId: "w1" } });
    expect(JSON.parse(resultText(result)).id).toBe("w1");
  });

  it("get-workout-count returns the count object", async () => {
    const client = await connectTestClient(
      stubFetch((url) =>
        url.pathname === "/v1/workouts/count" ? { body: { workout_count: 342 } } : undefined,
      ),
    );
    const result = await client.callTool({ name: "get-workout-count", arguments: {} });
    expect(JSON.parse(resultText(result))).toEqual({ workout_count: 342 });
  });

  it("get-workout-events forwards since and paginates events", async () => {
    let seenSince: string | null = null;
    const client = await connectTestClient(
      stubFetch((url) => {
        if (url.pathname === "/v1/workouts/events") {
          seenSince = url.searchParams.get("since");
          return {
            body: {
              page: 1,
              page_count: 1,
              events: [{ type: "deleted", id: "w9", deleted_at: "2026-07-01T00:00:00Z" }],
            },
          };
        }
        return undefined;
      }),
    );
    const result = await client.callTool({
      name: "get-workout-events",
      arguments: { since: "2026-06-01T00:00:00Z" },
    });
    expect(seenSince).toBe("2026-06-01T00:00:00Z");
    expect(JSON.parse(resultText(result)).items[0]?.type).toBe("deleted");
  });
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run tests/workouts-read.test.ts`
Expected: FAIL — cannot find module `../src/tools/workouts.js` (via server.ts edit) or tools missing

- [ ] **Step 3: Implement**

`src/tools/workouts.ts`:

```ts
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

export function registerWorkoutTools(server: McpServer, client: HevyClient): void {
  server.registerTool(
    "list-workouts",
    {
      title: "List workouts",
      description:
        "List logged workouts, most recent first. Returns { items, total_fetched, has_more }. " +
        "Each item includes exercises and sets with IDs needed for update-workout.",
      inputSchema: { limit: limitParam },
    },
    ({ limit }) => respond(() => client.paginate("/v1/workouts", "workouts", { limit })),
  );

  server.registerTool(
    "get-workout",
    {
      title: "Get workout",
      description: "Get a single workout's complete details (exercises, sets) by workout ID.",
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
          .describe("ISO 8601 timestamp; only events after this moment are returned"),
      },
    },
    ({ limit, since }) =>
      respond(() => client.paginate("/v1/workouts/events", "events", { limit, query: { since } })),
  );
}
```

In `src/server.ts`, add the import and registration:

```ts
import { registerWorkoutTools } from "./tools/workouts.js";
```

and inside `createServer`, after `registerUserTools(server, client);`:

```ts
  registerWorkoutTools(server, client);
```

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx vitest run tests/workouts-read.test.ts`
Expected: 6 passing

- [ ] **Step 5: Commit**

```bash
git add src/tools/workouts.ts src/server.ts tests/workouts-read.test.ts
git commit -m "feat: workout read tools (list, get, count, events)"
```

---

### Task 8: Workout Write Tools

**Files:**
- Modify: `src/tools/workouts.ts` (add schemas + `create-workout`, `update-workout`)
- Test: `tests/workouts-write.test.ts`

**Interfaces:**
- Consumes: `registerWorkoutTools` from Task 7, `HevyClient.post/put`
- Produces: `create-workout` and `update-workout` tools. Request body shape (`POST`/`PUT /v1/workouts`): `{ workout: { title, description?, start_time, end_time, is_private?, exercises: [{ exercise_template_id, superset_id?, notes?, sets: [{ type, weight_kg?, reps?, distance_meters?, duration_seconds?, custom_metric?, rpe? }] }] } }`

- [ ] **Step 1: Write the failing tests**

`tests/workouts-write.test.ts`:

```ts
import { describe, expect, it } from "vitest";
import { connectTestClient, resultText, stubFetch } from "./helpers.js";

const workoutArgs = {
  title: "Friday Leg Day",
  start_time: "2026-07-17T12:00:00Z",
  end_time: "2026-07-17T13:00:00Z",
  exercises: [
    {
      exercise_template_id: "D04AC939",
      sets: [
        { type: "warmup", weight_kg: 60, reps: 10 },
        { type: "normal", weight_kg: 140, reps: 5, rpe: 8.5 },
      ],
    },
  ],
};

describe("workout write tools", () => {
  it("create-workout POSTs the wrapped body and returns the created workout", async () => {
    let seen: { method?: string; body?: unknown } = {};
    const client = await connectTestClient(
      stubFetch((url, init) => {
        if (url.pathname === "/v1/workouts" && init?.method === "POST") {
          seen = { method: init.method, body: JSON.parse(String(init.body)) };
          return { status: 201, body: { id: "new-w", title: "Friday Leg Day" } };
        }
        return undefined;
      }),
    );
    const result = await client.callTool({ name: "create-workout", arguments: workoutArgs });
    expect(seen.body).toEqual({ workout: { ...workoutArgs, is_private: false } });
    expect(JSON.parse(resultText(result)).id).toBe("new-w");
  });

  it("create-workout rejects an invalid rpe before any HTTP call", async () => {
    const fetchStub = stubFetch(() => ({ body: {} }));
    const client = await connectTestClient(fetchStub);
    const bad = {
      ...workoutArgs,
      exercises: [
        {
          exercise_template_id: "D04AC939",
          sets: [{ type: "normal", weight_kg: 100, reps: 5, rpe: 5 }],
        },
      ],
    };
    const result = await client.callTool({ name: "create-workout", arguments: bad });
    expect(result.isError).toBe(true);
    expect(fetchStub).not.toHaveBeenCalled();
  });

  it("update-workout PUTs to the workout id", async () => {
    let seenPath: string | undefined;
    let seenBody: unknown;
    const client = await connectTestClient(
      stubFetch((url, init) => {
        if (init?.method === "PUT") {
          seenPath = url.pathname;
          seenBody = JSON.parse(String(init.body));
          return { body: { id: "w1", title: "Friday Leg Day" } };
        }
        return undefined;
      }),
    );
    await client.callTool({
      name: "update-workout",
      arguments: { workoutId: "w1", ...workoutArgs },
    });
    expect(seenPath).toBe("/v1/workouts/w1");
    expect(seenBody).toEqual({ workout: { ...workoutArgs, is_private: false } });
  });
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run tests/workouts-write.test.ts`
Expected: FAIL — tool `create-workout` not found

- [ ] **Step 3: Implement**

Add to `src/tools/workouts.ts` (module level, above `registerWorkoutTools`):

```ts
const rpeValues = [6, 7, 7.5, 8, 8.5, 9, 9.5, 10] as const;

const workoutSetSchema = z
  .object({
    type: z.enum(["warmup", "normal", "failure", "dropset"]).describe("Set type"),
    weight_kg: z.number().nullable().optional().describe("Weight in kilograms"),
    reps: z.number().int().nullable().optional().describe("Number of repetitions"),
    distance_meters: z.number().int().nullable().optional().describe("Distance in meters (cardio)"),
    duration_seconds: z.number().int().nullable().optional().describe("Duration in seconds (timed sets)"),
    custom_metric: z.number().nullable().optional().describe("Custom metric (steps/floors for stair machine)"),
    rpe: z
      .union(rpeValues.map((v) => z.literal(v)) as [z.ZodLiteral<number>, z.ZodLiteral<number>, ...z.ZodLiteral<number>[]])
      .nullable()
      .optional()
      .describe("Rating of Perceived Exertion — must be exactly 6, 7, 7.5, 8, 8.5, 9, 9.5, or 10"),
  })
  .strict(); // rejects routine-only fields like rep_range with a clear error

const workoutExerciseSchema = z.object({
  exercise_template_id: z
    .string()
    .describe("Exercise template ID (find it via an existing workout or exercise templates)"),
  superset_id: z
    .number()
    .int()
    .nullable()
    .optional()
    .describe("Superset group number; exercises sharing a number are supersetted. Omit if none."),
  notes: z.string().nullable().optional().describe("Notes on this exercise"),
  sets: z.array(workoutSetSchema).min(1).describe("Sets in order"),
});

const workoutBodyShape = {
  title: z.string().describe("Workout title"),
  description: z.string().nullable().optional().describe("Workout description"),
  start_time: z.string().describe("ISO 8601 start time, e.g. 2026-07-17T12:00:00Z"),
  end_time: z.string().describe("ISO 8601 end time"),
  is_private: z.boolean().default(false).describe("Whether the workout is private"),
  exercises: z.array(workoutExerciseSchema).min(1).describe("Exercises in order"),
};
```

Add inside `registerWorkoutTools`:

```ts
  server.registerTool(
    "create-workout",
    {
      title: "Log a workout",
      description:
        "Log a completed workout to Hevy. Weights are in kilograms. " +
        "Set types: warmup, normal, failure, dropset. RPE, if given, must be 6-10 in the allowed steps.",
      inputSchema: workoutBodyShape,
    },
    (args) => respond(() => client.post("/v1/workouts", { workout: args })),
  );

  server.registerTool(
    "update-workout",
    {
      title: "Update a workout",
      description:
        "Replace an existing workout's contents by ID. Send the FULL workout (all exercises and " +
        "sets) — this overwrites, it does not merge. Fetch it with get-workout first.",
      inputSchema: { workoutId: z.string().describe("The workout ID to update"), ...workoutBodyShape },
    },
    ({ workoutId, ...workout }) =>
      respond(() => client.put(`/v1/workouts/${workoutId}`, { workout })),
  );
```

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx vitest run tests/workouts-write.test.ts`
Expected: 3 passing

- [ ] **Step 5: Run full suite, typecheck, lint**

Run: `npx vitest run && npm run typecheck && npm run lint`
Expected: all green

- [ ] **Step 6: Commit**

```bash
git add src/tools/workouts.ts tests/workouts-write.test.ts
git commit -m "feat: create-workout and update-workout tools"
```

---

### Task 9: Routine Tools

**Files:**
- Create: `src/tools/routines.ts`
- Modify: `src/server.ts` (register routine tools)
- Test: `tests/routines.test.ts`

**Interfaces:**
- Consumes: `HevyClient.get/post/put/paginate`, `respond`
- Produces: `function registerRoutineTools(server: McpServer, client: HevyClient): void` with `list-routines`, `get-routine`, `create-routine`, `update-routine`.
  - `POST /v1/routines` body: `{ routine: { title, folder_id?, notes?, exercises: [{ exercise_template_id, superset_id?, rest_seconds?, notes?, sets: [...] }] } }`
  - `PUT /v1/routines/{id}` body: same but WITHOUT `folder_id` (API does not allow moving folders on update)
  - Routine sets differ from workout sets: they have `rep_range { start, end }` and NO `rpe`

- [ ] **Step 1: Write the failing tests**

`tests/routines.test.ts`:

```ts
import { describe, expect, it } from "vitest";
import { connectTestClient, resultText, stubFetch } from "./helpers.js";

const routineArgs = {
  title: "Upper A",
  notes: "Focus on progression",
  exercises: [
    {
      exercise_template_id: "05293BCA",
      rest_seconds: 120,
      sets: [{ type: "normal", weight_kg: 100, rep_range: { start: 6, end: 8 } }],
    },
  ],
};

describe("routine tools", () => {
  it("registers all four routine tools", async () => {
    const client = await connectTestClient(stubFetch(() => undefined));
    const { tools } = await client.listTools();
    const names = tools.map((t) => t.name);
    for (const name of ["list-routines", "get-routine", "create-routine", "update-routine"]) {
      expect(names).toContain(name);
    }
  });

  it("list-routines paginates the routines key", async () => {
    const client = await connectTestClient(
      stubFetch((url) =>
        url.pathname === "/v1/routines"
          ? { body: { page: 1, page_count: 1, routines: [{ id: "r1", title: "Upper A" }] } }
          : undefined,
      ),
    );
    const result = await client.callTool({ name: "list-routines", arguments: {} });
    expect(JSON.parse(resultText(result)).items[0]?.id).toBe("r1");
  });

  it("get-routine fetches by id", async () => {
    const client = await connectTestClient(
      stubFetch((url) =>
        url.pathname === "/v1/routines/r1" ? { body: { id: "r1", title: "Upper A" } } : undefined,
      ),
    );
    const result = await client.callTool({ name: "get-routine", arguments: { routineId: "r1" } });
    expect(JSON.parse(resultText(result)).title).toBe("Upper A");
  });

  it("create-routine POSTs the wrapped body including folder_id null default", async () => {
    let seenBody: unknown;
    const client = await connectTestClient(
      stubFetch((url, init) => {
        if (url.pathname === "/v1/routines" && init?.method === "POST") {
          seenBody = JSON.parse(String(init.body));
          return { status: 201, body: { id: "new-r", title: "Upper A" } };
        }
        return undefined;
      }),
    );
    const result = await client.callTool({ name: "create-routine", arguments: routineArgs });
    expect(seenBody).toEqual({ routine: { ...routineArgs, folder_id: null } });
    expect(JSON.parse(resultText(result)).id).toBe("new-r");
  });

  it("update-routine PUTs without folder_id", async () => {
    let seenPath: string | undefined;
    let seenBody: unknown;
    const client = await connectTestClient(
      stubFetch((url, init) => {
        if (init?.method === "PUT") {
          seenPath = url.pathname;
          seenBody = JSON.parse(String(init.body));
          return { body: { id: "r1", title: "Upper A" } };
        }
        return undefined;
      }),
    );
    await client.callTool({
      name: "update-routine",
      arguments: { routineId: "r1", ...routineArgs },
    });
    expect(seenPath).toBe("/v1/routines/r1");
    expect(seenBody).toEqual({ routine: routineArgs });
  });

  it("rejects rpe on routine sets (routines use rep_range instead)", async () => {
    const fetchStub = stubFetch(() => ({ body: {} }));
    const client = await connectTestClient(fetchStub);
    const bad = {
      ...routineArgs,
      exercises: [
        { exercise_template_id: "05293BCA", sets: [{ type: "normal", rpe: 8 }] },
      ],
    };
    const result = await client.callTool({ name: "create-routine", arguments: bad });
    expect(result.isError).toBe(true);
    expect(fetchStub).not.toHaveBeenCalled();
  });
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run tests/routines.test.ts`
Expected: FAIL — routine tools not registered

- [ ] **Step 3: Implement**

`src/tools/routines.ts`:

```ts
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

// Routine sets carry rep_range targets instead of a logged rpe.
const routineSetSchema = z
  .object({
    type: z.enum(["warmup", "normal", "failure", "dropset"]).describe("Set type"),
    weight_kg: z.number().nullable().optional().describe("Target weight in kilograms"),
    reps: z.number().int().nullable().optional().describe("Target reps (use rep_range for a range)"),
    distance_meters: z.number().int().nullable().optional().describe("Target distance in meters"),
    duration_seconds: z.number().int().nullable().optional().describe("Target duration in seconds"),
    custom_metric: z.number().nullable().optional().describe("Custom metric (steps/floors)"),
    rep_range: z
      .object({
        start: z.number().int().describe("Lower bound of target reps"),
        end: z.number().int().describe("Upper bound of target reps"),
      })
      .nullable()
      .optional()
      .describe("Target rep range, e.g. { start: 6, end: 8 }"),
  })
  .strict();

const routineExerciseSchema = z.object({
  exercise_template_id: z.string().describe("Exercise template ID"),
  superset_id: z
    .number()
    .int()
    .nullable()
    .optional()
    .describe("Superset group number; exercises sharing a number are supersetted. Omit if none."),
  rest_seconds: z.number().int().nullable().optional().describe("Rest between sets, in seconds"),
  notes: z.string().nullable().optional().describe("Coaching notes for this exercise"),
  sets: z.array(routineSetSchema).min(1).describe("Prescribed sets in order"),
});

const routineCoreShape = {
  title: z.string().describe("Routine title"),
  notes: z.string().optional().describe("Routine notes"),
  exercises: z.array(routineExerciseSchema).min(1).describe("Exercises in order"),
};

export function registerRoutineTools(server: McpServer, client: HevyClient): void {
  server.registerTool(
    "list-routines",
    {
      title: "List routines",
      description:
        "List saved workout routines (training templates). Returns { items, total_fetched, has_more }.",
      inputSchema: { limit: limitParam },
    },
    ({ limit }) => respond(() => client.paginate("/v1/routines", "routines", { limit })),
  );

  server.registerTool(
    "get-routine",
    {
      title: "Get routine",
      description: "Get a single routine's complete details (exercises, prescribed sets) by ID.",
      inputSchema: { routineId: z.string().describe("The routine ID (UUID)") },
    },
    ({ routineId }) => respond(() => client.get(`/v1/routines/${routineId}`)),
  );

  server.registerTool(
    "create-routine",
    {
      title: "Create routine",
      description:
        "Create a new workout routine. Weights in kilograms. Routine sets take rep_range " +
        "targets (not RPE). folder_id null puts it in the default My Routines folder.",
      inputSchema: {
        ...routineCoreShape,
        folder_id: z
          .number()
          .int()
          .nullable()
          .default(null)
          .describe("Routine folder ID, or null for the default My Routines folder"),
      },
    },
    (args) => respond(() => client.post("/v1/routines", { routine: args })),
  );

  server.registerTool(
    "update-routine",
    {
      title: "Update routine",
      description:
        "Replace an existing routine's contents by ID. Send the FULL routine (all exercises and " +
        "sets) — this overwrites, it does not merge. Fetch it with get-routine first. " +
        "Note: the folder cannot be changed via update.",
      inputSchema: { routineId: z.string().describe("The routine ID to update"), ...routineCoreShape },
    },
    ({ routineId, ...routine }) =>
      respond(() => client.put(`/v1/routines/${routineId}`, { routine })),
  );
}
```

In `src/server.ts`, add:

```ts
import { registerRoutineTools } from "./tools/routines.js";
```

and inside `createServer`, after `registerWorkoutTools(server, client);`:

```ts
  registerRoutineTools(server, client);
```

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx vitest run tests/routines.test.ts`
Expected: 6 passing

- [ ] **Step 5: Run full suite, typecheck, lint**

Run: `npx vitest run && npm run typecheck && npm run lint`
Expected: all green — 11 tools total registered

- [ ] **Step 6: Commit**

```bash
git add src/tools/routines.ts src/server.ts tests/routines.test.ts
git commit -m "feat: routine tools (list, get, create, update)"
```

---

### Task 10: Smoke Script, README, Packaging

**Files:**
- Create: `scripts/smoke.mjs`, `README.md` (replace stub), `LICENSE`
- Test: manual smoke run (requires a real HEVY_API_KEY) + `npm pack` dry run

**Interfaces:**
- Consumes: built `dist/index.js` (Task 6), all 11 tools
- Produces: `npm run smoke` (end-to-end check over real stdio), user-facing README, publishable package

- [ ] **Step 1: Write the smoke script**

`scripts/smoke.mjs`:

```js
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
```

- [ ] **Step 2: Write the README**

`README.md` (replace the one-line stub):

```markdown
# super-hevy-mcp

MCP server for the [Hevy](https://hevy.com) workout tracker — full API coverage,
built for serious lifters. Ask Claude about your training history, log workouts,
and manage routines straight from chat.

## Requirements

- Node.js 20+
- A Hevy Pro subscription (the Hevy API requires Pro)
- A Hevy API key: https://hevy.com/settings?developer

## Setup

### Claude Code

```bash
claude mcp add super-hevy -e HEVY_API_KEY=<your-key> -- npx -y super-hevy-mcp
```

### Claude Desktop

Add to `claude_desktop_config.json`:

```json
{
  "mcpServers": {
    "super-hevy": {
      "command": "npx",
      "args": ["-y", "super-hevy-mcp"],
      "env": { "HEVY_API_KEY": "<your-key>" }
    }
  }
}
```

## Tools (v0.1)

| Tool | Description |
| --- | --- |
| `get-user-info` | Your Hevy profile |
| `list-workouts` | Logged workouts, most recent first (`limit` up to 100) |
| `get-workout` | One workout with all exercises and sets |
| `get-workout-count` | Total workouts on the account |
| `get-workout-events` | Workout updates/deletes since a date (for syncing) |
| `create-workout` | Log a completed workout |
| `update-workout` | Replace a workout's contents |
| `list-routines` | Saved routines (`limit` up to 100) |
| `get-routine` | One routine with prescribed sets |
| `create-routine` | Create a routine |
| `update-routine` | Replace a routine's contents |

Weights are kilograms. Workout sets accept RPE (6-10); routine sets accept
`rep_range` targets. Responses are trimmed (no null noise) to keep context lean.

Coming next: exercise templates, routine folders, exercise history, body
measurements — then bodybuilding-focused analysis tools.

## Development

```bash
npm install
npm test          # unit + integration tests (mocked HTTP)
npm run smoke     # end-to-end against the real API (needs HEVY_API_KEY)
npm run build
```

## License

MIT
```

- [ ] **Step 3: Add the MIT LICENSE file**

`LICENSE`: standard MIT text with `Copyright (c) 2026 Stone C. Lasley`.

- [ ] **Step 4: Verify packaging**

Run: `npm run build && npm pack --dry-run`
Expected: tarball named `super-hevy-mcp-0.1.0.tgz` containing `dist/index.js`, `README.md`, `LICENSE`, `package.json` — and no `src/` or `tests/`.

- [ ] **Step 5: Run the smoke test (requires the user's real key)**

Run (bash): `HEVY_API_KEY=<real key> npm run smoke`
Expected: `tools registered: 11`, user info JSON, `Smoke test OK`. If no key is available in the execution environment, ask the user to run it and paste the output — do not skip silently.

- [ ] **Step 6: Commit**

```bash
git add scripts/smoke.mjs README.md LICENSE
git commit -m "docs: README, MIT license, end-to-end smoke script"
```

---

### Task 11: CI and Publish Workflow

**Files:**
- Create: `.github/workflows/ci.yml`, `.github/workflows/publish.yml`

**Interfaces:**
- Consumes: npm scripts from Task 1
- Produces: CI on every push/PR; npm publish on `v*` tags (requires `NPM_TOKEN` repo secret — remind the user to add it)

- [ ] **Step 1: Write the CI workflow**

`.github/workflows/ci.yml`:

```yaml
name: CI
on:
  push:
    branches: [main]
  pull_request:

jobs:
  test:
    runs-on: ubuntu-latest
    strategy:
      matrix:
        node-version: [20, 22]
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with:
          node-version: ${{ matrix.node-version }}
          cache: npm
      - run: npm ci
      - run: npm run lint
      - run: npm run typecheck
      - run: npm test
      - run: npm run build
```

- [ ] **Step 2: Write the publish workflow**

`.github/workflows/publish.yml`:

```yaml
name: Publish
on:
  push:
    tags: ["v*"]

jobs:
  publish:
    runs-on: ubuntu-latest
    permissions:
      contents: read
      id-token: write
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with:
          node-version: 22
          cache: npm
          registry-url: https://registry.npmjs.org
      - run: npm ci
      - run: npm test
      - run: npm run build
      - run: npm publish --provenance --access public
        env:
          NODE_AUTH_TOKEN: ${{ secrets.NPM_TOKEN }}
```

- [ ] **Step 3: Validate workflow syntax locally**

Run: `npx --yes yaml-lint .github/workflows/ci.yml .github/workflows/publish.yml` (or open both files and confirm valid YAML if the linter is unavailable).
Expected: no syntax errors.

- [ ] **Step 4: Commit**

```bash
git add .github
git commit -m "ci: test matrix and tag-triggered npm publish"
```

- [ ] **Step 5: Remind the user**

Tell the user: publishing requires an `NPM_TOKEN` secret in the GitHub repo settings (npm automation token with publish rights), and the repo must be pushed to GitHub for CI to run. Releasing v0.1.0 = `git tag v0.1.0 && git push --tags` once they're ready.

---

## Deferred to Tier 2 (v0.2) — NOT in this plan

`list-exercise-templates`, `get-exercise-template`, `create-exercise-template`, `list-routine-folders`, `get-routine-folder`, `create-routine-folder`, `get-exercise-history`, `list-body-measurements`, `get-body-measurement`, `create-body-measurement`, `update-body-measurement`. The `register*(server, client)` pattern and `respond()`/`paginate()` helpers are designed so these slot in as new `src/tools/*.ts` files plus one line each in `server.ts`.
