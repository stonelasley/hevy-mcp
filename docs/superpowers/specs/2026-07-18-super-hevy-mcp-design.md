# super-hevy-mcp — Design

**Date:** 2026-07-18
**Status:** Approved design, pre-implementation

## Purpose

An MCP server exposing the full [Hevy public API](https://api.hevyapp.com/docs/) (weight-training app, Pro-only API) to MCP clients such as Claude Code and Claude Desktop. Long-term goal: tailor it to hardcore competitive bodybuilding; this spec covers the foundation — complete, well-shaped API coverage. Bodybuilding-specific analysis tools and prompts are explicitly deferred to a later iteration.

Published to npm as `super-hevy-mcp` (name verified available; `hevy-mcp` is taken by an existing unrelated package).

## Decisions Made

| Decision | Choice |
|---|---|
| Stack | TypeScript, official `@modelcontextprotocol/sdk`, Node ≥ 20, ESM |
| Transport | stdio only |
| Distribution | npm package `super-hevy-mcp` with `bin` entry (`npx super-hevy-mcp`) |
| Tool granularity | One tool per endpoint (~22 tools) |
| Response shaping | Trimmed & flattened (drop nulls, compact sets); unknown fields pass through |
| Codegen | None — hand-written client, Zod input schemas, and types. Extracted OpenAPI spec vendored at `docs/hevy-openapi.json` as reference only |
| Auth | `HEVY_API_KEY` env var → `api-key` header; fail fast at startup with instructions if missing |
| Iteration | v0.1 = Tier 1 (user, workouts, routines); v0.2 = Tier 2 (rest of API); later = bodybuilding layer |

## Architecture

```
super-hevy-mcp/
├── src/
│   ├── index.ts            # entry: bin shebang, starts stdio server
│   ├── server.ts           # McpServer setup, registers all tools
│   ├── client.ts           # HevyClient — thin fetch wrapper (auth, base URL, pagination, errors)
│   ├── config.ts           # reads HEVY_API_KEY, fails fast with clear message
│   ├── trim.ts             # response trimming/flattening helpers
│   └── tools/
│       ├── user.ts                 # 1 tool  (tier 1)
│       ├── workouts.ts             # 6 tools (tier 1)
│       ├── routines.ts             # 4 tools (tier 1)
│       ├── exercise-templates.ts   # 3 tools (tier 2)
│       ├── routine-folders.ts      # 3 tools (tier 2)
│       ├── exercise-history.ts     # 1 tool  (tier 2)
│       └── body-measurements.ts    # 4 tools (tier 2)
├── docs/hevy-openapi.json  # vendored spec (reference only, not wired into build)
├── tests/                  # vitest: one file per tool group + client
└── package.json            # bin: super-hevy-mcp → dist/index.js
```

Layering rules:

- `HevyClient` knows nothing about MCP; tools know nothing about HTTP.
- Each `tools/*.ts` exports `register(server, client)` — groups are independently testable, and tier 2 files slot in without touching tier 1.
- Tools call client → trim → return JSON as text content.

Tooling: `tsup` (build to `dist/`), `vitest` (tests), `biome` (lint/format).

## Tool Inventory

Names are kebab-case verb phrases; endpoint mapping is 1:1.

### Tier 1 (v0.1) — 11 tools

| Tool | Endpoint |
|---|---|
| `get-user-info` | GET /v1/user/info |
| `list-workouts` | GET /v1/workouts |
| `get-workout` | GET /v1/workouts/{workoutId} |
| `get-workout-count` | GET /v1/workouts/count |
| `get-workout-events` | GET /v1/workouts/events |
| `create-workout` | POST /v1/workouts |
| `update-workout` | PUT /v1/workouts/{workoutId} |
| `list-routines` | GET /v1/routines |
| `get-routine` | GET /v1/routines/{routineId} |
| `create-routine` | POST /v1/routines |
| `update-routine` | PUT /v1/routines/{routineId} |

### Tier 2 (v0.2) — 11 tools

| Tool | Endpoint |
|---|---|
| `list-exercise-templates` | GET /v1/exercise_templates |
| `get-exercise-template` | GET /v1/exercise_templates/{exerciseTemplateId} |
| `create-exercise-template` | POST /v1/exercise_templates |
| `list-routine-folders` | GET /v1/routine_folders |
| `get-routine-folder` | GET /v1/routine_folders/{folderId} |
| `create-routine-folder` | POST /v1/routine_folders |
| `get-exercise-history` | GET /v1/exercise_history/{exerciseTemplateId} (start_date/end_date params) |
| `list-body-measurements` | GET /v1/body_measurements |
| `get-body-measurement` | GET /v1/body_measurements/{date} |
| `create-body-measurement` | POST /v1/body_measurements (409 if date exists) |
| `update-body-measurement` | PUT /v1/body_measurements/{date} (full overwrite) |

The API has no DELETE endpoints, so this is complete coverage.

## Pagination

Hevy caps `pageSize` at 10 — the one API wart we smooth over. List tools take a single `limit` param (default 10, max 100); `HevyClient` auto-paginates internally and returns `{ items, total_fetched, has_more }`. This is the only deviation from 1:1 parameter mapping; the endpoint mapping itself stays 1:1.

## Response Trimming (`trim.ts`)

- Drop `null` and empty fields.
- Flatten each set to a compact line item — only present fields (`type`, `weight_kg`, `reps`, `rpe`, `duration_seconds`, `distance_meters`, `custom_metric`).
- Keep all IDs (needed for subsequent `update-*` calls) and ISO dates untouched.
- Unknown fields pass through — API additions appear rather than vanish, and API changes don't crash the server.

## Write Tools

Input Zod schemas mirror the API request bodies (workout/routine → exercises → sets, with `exercise_template_id`, weights in kg, reps, RPE, set types `warmup`/`normal`/`failure`/`dropset`). RPE is a constrained enum: 6, 7, 7.5, 8, 8.5, 9, 9.5, 10 — the Zod schema enforces these exact values. Tool descriptions spell out units and shapes so the model constructs valid payloads first try. No extra confirmation layer — the MCP client's tool-approval flow is the safety gate.

## Error Handling

Client maps HTTP failures to short, actionable MCP tool errors (`isError: true`), never crashes:

| Status | Message |
|---|---|
| 401 | "Invalid or missing HEVY_API_KEY" |
| 403 | "This endpoint requires Hevy Pro" |
| 404 | "Not found: {resource} {id}" |
| 409 | Pass through Hevy's conflict detail (body measurements) |
| 400 | Pass through Hevy's validation detail |
| 429 | "Rate limited by Hevy — retry shortly" |

No automatic retries in v0.1.

## Testing

- `vitest` with mocked `fetch` — per-tool-group tests asserting endpoint, params, and trimming; client tests for auth header, pagination loop, and error mapping.
- No live-API tests in CI (requires a real Pro key).
- Manual smoke script `npm run smoke` calls `get-user-info` with the local key.

## Packaging & CI

- npm `super-hevy-mcp`, `bin` entry for `npx super-hevy-mcp`.
- README with Claude Code / Claude Desktop config snippets (env var setup, where to get an API key: Hevy web app, Pro required).
- GitHub Actions: lint + test on push; publish to npm on version tag.

## Out of Scope (deferred)

- Bodybuilding analysis tools (volume by muscle group, progressive overload reports, training frequency).
- Bodybuilding MCP prompts (weekly check-in, split critique, prep review).
- Body-composition/prep tracking emphasis.
- HTTP transport / hosting.
- Automatic retries and caching.
