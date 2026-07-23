# Tier 3 — Bodybuilding Analysis Layer (v0.3) — Design

**Date:** 2026-07-23
**Status:** Approved by repo owner 2026-07-23 — implementing
**Prerequisite:** Tier 2 complete — full API coverage (22 tools) merged to `main`. ✅

## Purpose

Tier 3 is what makes `super-hevy-mcp` more than an API wrapper: server-side aggregation so the
LLM receives pre-crunched training metrics instead of re-deriving them from hundreds of paginated
workouts. Target user: a serious/competitive bodybuilder asking questions like "is my back volume
where it should be?", "is my bench progressing?", "how often am I hitting legs?".

## Scope decision — what ships in v0.3

Issue #7 deferred three candidate areas. Per YAGNI, **v0.3 ships the computed analysis tools
only.** The other two areas are explicitly deferred:

| Area | v0.3? | Rationale |
|---|---|---|
| **Computed analysis tools** (3) | ✅ Ship | The differentiating core; everything else builds on these. |
| Bodybuilding MCP prompts | ⛔ Defer to v0.4 | Prompts are thin wrappers that *call* these tools; design them once the tools exist and their real output shapes are known. |
| Body-composition/prep emphasis | ⛔ Defer to v0.4 | `list-body-measurements` already exposes the raw data; a rolling-average/rate-of-change tool is a natural v0.4 addition once analysis patterns are proven. |

**v0.3 tools (3):** `get-volume-by-muscle-group`, `get-progressive-overload-report`,
`get-training-frequency`.

## Shared foundations

### Set-counting rules (apply to every tool)
- **Working set** = a set whose `type`/`set_type` is `normal`, `failure`, or `dropset`.
- **Warmups are excluded** from all volume, set counts, and e1RM — `type === "warmup"` is dropped.
- **Tonnage** of a set = `weight_kg × reps` (only when both present; otherwise the set contributes
  to set-count but not tonnage).
- **e1RM (estimated 1-rep max)** uses the **Epley formula**: `e1RM = weight_kg × (1 + reps / 30)`.
  Chosen over Brzycki because it degrades more sensibly at higher rep ranges (8–15) common in
  hypertrophy work, and is the most widely recognized. Computed only for working sets with both
  `weight_kg > 0` and `reps ≥ 1`. Documented in each tool's description so callers know the model.

### Muscle-group attribution
Volume/frequency tools must map each performed exercise to a muscle group. The source of truth is
the exercise template's `primary_muscle_group` (from `GET /v1/exercise_templates/{id}`, already
wrapped by `get-exercise-template`).
- **v0.3 attributes working sets to the `primary_muscle_group` only.** Secondary muscles
  (`secondary_muscle_groups`) are **out of scope for v0.3** (fractional-set accounting is a
  documented v0.4 option) to keep the math unambiguous and the volume landmarks comparable to
  standard "sets per muscle per week" guidance.
- Building the `exercise_template_id → primary_muscle_group` map requires fetching each distinct
  template seen in the window. Tools **cache this map for the duration of a single call** (fetch
  each distinct id at most once) to bound cost.

### Pagination cost strategy + partial-result contract
Analysis spans a date window, so these tools cannot use the simple `paginate(limit)` idiom — they
page `/v1/workouts` (most-recent-first) until the window is covered. To bound cost:
- **Hard cap:** `MAX_WORKOUT_PAGES = 30` (i.e. up to 300 workouts, pageSize=10) per call.
- **Stop conditions:** stop when a workout with `start_time` earlier than the window start is
  reached (window fully covered), OR the page cap is hit.
- **Partial-result contract:** every analysis tool returns a `coverage` object:
  ```
  coverage: {
    workouts_analyzed: number,
    window_start: string,        // ISO — the requested window start
    earliest_workout_seen: string, // ISO — oldest workout actually fetched
    truncated: boolean           // true if the page cap stopped us before covering window_start
  }
  ```
  When `truncated: true`, the caller knows the window is incomplete (metrics cover only back to
  `earliest_workout_seen`). This reuses the spirit of Tier 1/2's `has_more` idiom.
- The template-map fetches are separate GETs; the cap governs workout pages only (template fetches
  are deduped and typically << workout pages).

### Common input: time window
Each tool accepts a window as **`weeks` (int, default 8, max 52)** — analyze the last N ISO weeks
ending today. (A future `start_date`/`end_date` variant is out of scope for v0.3; `weeks` covers
the common "recent training block" question and keeps the window unambiguous.) Weeks are bucketed
by **ISO-8601 week (Mon–Sun)**.

## Tool specs

### 1. `get-volume-by-muscle-group`
**Question answered:** "How many working sets / how much tonnage am I doing per muscle group per
week?" (volume-landmark check).

- **Input:** `{ weeks?: int (1–52, default 8) }`
- **Endpoints:** pages `GET /v1/workouts`; `GET /v1/exercise_templates/{id}` per distinct template.
- **Math:** for each working set in the window, attribute to its exercise's
  `primary_muscle_group`; bucket by ISO week. Per (muscle_group × week): `sets` (count) and
  `tonnage_kg` (sum weight×reps). Also a per-muscle-group **weekly average** across the window.
- **Output:**
  ```
  {
    weeks: 8,
    by_muscle_group: [
      { muscle_group: "chest", weekly_avg_sets: 14.5, weekly_avg_tonnage_kg: 8200,
        per_week: [ { week: "2026-W25", sets: 15, tonnage_kg: 8400 }, ... ] },
      ...
    ],
    coverage: { ...as above }
  }
  ```

### 2. `get-progressive-overload-report`
**Question answered:** "Is exercise X progressing?" — top-set and e1RM trend over time.

- **Input:** `{ exerciseTemplateId: string, weeks?: int (1–52, default 12) }`
- **Endpoint:** `GET /v1/exercise_history/{exerciseTemplateId}` with `start_date`/`end_date`
  derived from `weeks` (this endpoint is **not paginated** — cheap, one call; no page cap needed).
- **Math:** group history sets by workout (session). Per session compute: `top_weight_kg`
  (heaviest working set), `best_e1RM_kg` (max Epley over working sets), `working_sets`,
  `session_tonnage_kg`. Order sessions by date. Also report **trend**: best_e1RM delta and % change
  from first to last session in window, and the all-time-in-window peak e1RM.
- **Output:**
  ```
  {
    exercise_template_id: "...",
    weeks: 12,
    sessions: [ { date: "2026-07-10", top_weight_kg: 140, best_e1RM_kg: 165.2,
                  working_sets: 4, session_tonnage_kg: 4100 }, ... ],
    trend: { first_e1RM_kg, last_e1RM_kg, delta_kg, pct_change, peak_e1RM_kg },
    coverage: { workouts_analyzed: <#sessions>, window_start, earliest_workout_seen, truncated: false }
  }
  ```
  (Warmup sets excluded. If the exercise has no working sets in the window, `sessions: []` and a
  clear note.)

### 3. `get-training-frequency`
**Question answered:** "How many sessions per week, and how often do I train each muscle group?"

- **Input:** `{ weeks?: int (1–52, default 8) }`
- **Endpoints:** pages `GET /v1/workouts`; `GET /v1/exercise_templates/{id}` per distinct template
  (for per-muscle frequency).
- **Math:** per ISO week: `sessions` (count of distinct workouts). Per muscle group: number of
  **distinct days** it was trained per week (a muscle is "hit" on a day if ≥1 working set targets
  its primary group), averaged across the window.
- **Output:**
  ```
  {
    weeks: 8,
    weekly_sessions_avg: 4.2,
    per_week: [ { week: "2026-W25", sessions: 4 }, ... ],
    muscle_group_frequency: [ { muscle_group: "back", avg_days_per_week: 2.0 }, ... ],
    coverage: { ...as above }
  }
  ```

## Architecture / patterns (unchanged from Tier 1/2)
- New files: `src/tools/analysis.ts` (or one file per tool) exporting `registerAnalysisTools` (or
  three `register*` fns), wired in `server.ts`. Shared aggregation helpers (window→date range,
  ISO-week bucketing, Epley, working-set filter, template-map builder with per-call cache, capped
  workout pager) go in a new `src/analysis/` module so tool files stay thin and the math is
  unit-testable in isolation.
- `HevyClient` gains a small capped-pager helper OR the analysis module composes existing
  `client.get`; **no breaking changes** to the client's public surface.
- TDD with `connectTestClient`/`stubFetch`, stubbing multi-week workout fixtures + template
  responses. Each tool also gets direct unit tests for its pure aggregation functions (Epley,
  bucketing, attribution, cap/truncation behavior).
- Every tool response goes through `respond()`/`trim()` as usual.

## Decomposition (one PR per unit)
1. **PR A — analysis foundations:** `src/analysis/` pure helpers (window/date math, ISO-week
   bucketing, Epley e1RM, working-set filter, capped workout pager, template-map cache) + unit
   tests. No tools yet.
2. **PR B — `get-progressive-overload-report`** (cheapest: single non-paginated endpoint; validates
   the e1RM/session-grouping helpers end-to-end).
3. **PR C — `get-volume-by-muscle-group`** (exercises the capped pager + template-map attribution).
4. **PR D — `get-training-frequency`** (reuses pager + template map; smallest incremental).
5. Each PR: README tool-table + description updates; version bump to `0.3.0` handled in the final
   PR (with the SERVER_VERSION sync test from #6 keeping it honest).

## Out of scope for v0.3 (deferred to v0.4+)
- MCP prompts (weekly check-in, split critique, prep review).
- Body-composition/prep analytics over `list-body-measurements` (rolling weight avg, rate-of-change
  vs. target, measurement deltas).
- Secondary-muscle fractional-set accounting.
- Custom `start_date`/`end_date` windows (only `weeks` in v0.3).
- Bodyweight-load handling for bodyweight exercises in tonnage (v0.3 tonnage counts external
  `weight_kg` only; documented in tool descriptions).
- Configurable e1RM formula (Epley is fixed in v0.3).

## Resolved decisions (repo owner, 2026-07-23)
1. **e1RM formula:** Epley — approved.
2. **Muscle attribution:** primary muscle group only for v0.3; secondary-muscle fractional credit
   deferred — approved.
3. **Window model:** `weeks` param only (no explicit date range) for v0.3 — approved.
4. **Bodyweight tonnage:** count only external `weight_kg` (bodyweight lifts contribute sets, 0
   tonnage) — approved.
