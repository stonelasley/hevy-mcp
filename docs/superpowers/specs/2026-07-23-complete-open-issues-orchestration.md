# Completing All Open Issues — Orchestration Plan

**Date:** 2026-07-23
**Status:** Approved, executing
**Scope:** GitHub issues #2, #3, #4, #5, #6, #7 (all open issues on `stonelasley/hevy-mcp`)

## Context

The repo's `main` branch contains only docs (design spec + Tier 1 implementation plan). The
full Tier 1 implementation (11 tools, client, tests, CI, README) lives on
`origin/worktree-tier1` — 11 commits *ahead* of `main`. GitHub PR #1 is marked MERGED, but the
code never landed on `main` (main is at the pre-implementation docs commit, a strict ancestor of
the branch). All Tier 2 issues (#2–#5) reference Tier 1 files (`src/tools/routines.ts`,
`src/client.ts`, `src/tool-helpers.ts`, `tests/helpers.ts`) as the canonical pattern to copy, so
Tier 1 must be on `main` before any other work.

## Issues, dependency-sorted

| Step | Issue | Work | Depends on |
|---|---|---|---|
| P0 | — | Integrate Tier 1 onto `main` (fast-forward `worktree-tier1`) | — |
| 1 | #2 | `list/get/create-exercise-template` (3 tools) | P0 |
| 1 | #3 | `list/get/create-routine-folder` (3 tools) | P0 |
| 1 | #4 | `get-exercise-history` (1 tool) | P0 |
| 1 | #5 | `list/get/create/update-body-measurement` (4 tools) | P0 |
| 2 | #6 | Hardening: publish tag guard, SERVER_VERSION sync test, hoist `limitParam` | #2–#5 |
| 3 | #7 | Tier 3 bodybuilding layer: design → owner approval → implement | #2–#5 |

Step-1 issues are mutually independent and run in **parallel**. #6 follows because its
`limitParam` hoist consolidates the copies #2–#5 introduce. #7 is last (needs full Tier 2
coverage) and has a human approval gate.

## Execution model

- **Delivery:** one PR per issue, each closing its issue via `Closes #N`. Matches the repo's
  existing PR-per-unit flow (PR #1).
- **Parallelism:** #2–#5 each built by a **Sonnet** subagent in an isolated git worktree
  branched from post-Tier-1 `main`. Work is mechanical, tightly specified, with explicit
  acceptance criteria — appropriate for Sonnet. Orchestration, integration, conflict resolution,
  and the #7 design are done by Opus (the main session).
- **Shared-file conflicts:** the only cross-issue touch-points are `src/server.ts` (one import +
  one `register*()` call per issue) and the `README` tool table — purely additive. Integrated
  sequentially; additive conflicts resolved by the orchestrator, full suite re-run after each
  integration.
- **Verification gate (every issue):** `npx vitest run && npm run typecheck && npm run lint &&
  npm run build` must be green in the worktree before a PR opens, and re-verified on `main` after
  each integration. TDD: failing tests first, per each issue's acceptance criteria.
- **No release actions:** no `npm publish`, no version tags pushed. #6 only hardens the existing
  publish workflow's guard.

## #7 handling (design-gated)

1. Produce `docs/superpowers/specs/YYYY-MM-DD-bodybuilding-layer-design.md` answering the
   questions the issue enumerates (which areas ship in v0.3 — recommend analysis tools only per
   YAGNI; per-tool input/output/endpoints/aggregation math; pagination cost cap + partial-result
   contract; out-of-scope).
2. Bring the design doc to the repo owner for approval (hard gate in the issue's acceptance
   criteria).
3. On approval, implement the v0.3 analysis tools following established patterns (new
   `src/tools/*.ts`, `register*`, `respond()`, TDD with `connectTestClient`/`stubFetch`), one PR
   per tool, README updates.

## Risks / flags

- **PR #1 merge-state anomaly:** GitHub shows PR #1 merged though its code is absent from `main`.
  Fast-forwarding resolves the immediate need; the inconsistency is noted for the owner in case
  it signals a process issue (e.g. an accidental revert of `main`).
- **Subagent API ambiguity:** anything not resolved by the issue body + vendored
  `docs/hevy-openapi.json` escalates to the orchestrator, and to the owner only if not
  confidently resolvable.
