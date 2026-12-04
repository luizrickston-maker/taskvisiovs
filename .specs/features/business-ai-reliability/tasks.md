# Business AI execution reliability tasks

## Test Coverage Matrix

| Layer | Tests | Criteria |
| --- | --- | --- |
| Executor | Native scratch integration | REL-01, REL-02 |
| Prompt and status | Pure unit tests | REL-03, REL-04, REL-05, REL-06, REL-07 |
| Regression | Existing suites unchanged | REL-08 |

## Gate Check Commands

| Gate | Command |
| --- | --- |
| Quick | npm.cmd test -- business-ai engine routing agent |
| Full | npm.cmd run test:db -- business-ai |
| Build | npm.cmd test; npm.cmd run test:db; npm.cmd run build; targeted lint and backend typecheck |

## Parallel Execution Contract

Two lots touch disjoint file sets and may run at the same time. The scratch database is a single shared database dropped and recreated on every run, so **only the SQL lot may run `test:db`**, and only one process at a time. Each lot runs only its own targeted tests; the orchestrator runs the full suite once after merging.

| Lot | Files it may touch |
| --- | --- |
| S — SQL | `supabase/migrations/20261204120000_business_ai_reliability.sql`, `tests/db/business-ai-reliability.test.ts` |
| P — prompt and status | `supabase/functions/_shared/business-ai/agent.ts`, `agent.test.ts`, `supabase/functions/_shared/business-ai/http.ts`, `http.test.ts` |

Shared contract, fixed before dispatch and neither side may change unilaterally:

- Refusal message for a non-UUID value: `Field <column> on <resource> expects a UUID id; use list to obtain it before writing.`
- The refusal must be raised inside `business_ai_command` where a write value is cast, so it is recorded as a normal `{ok:false}` action result and never escapes as a driver error.
- Run status rule: failed only when nothing succeeded after the last failure, or when no answer was produced.

## Execution Plan

```text
T1 || T2 -> T3
```

## Task Breakdown

### T1 (lot S): Refuse non-UUID writes with an actionable message
**What**: Raise a named refusal instead of letting a UUID column cast fail, and cover it with real PostgreSQL cases.
**Where**: supabase/migrations/20261204120000_business_ai_reliability.sql
**Depends on**: None
**Tests**: tests/db/business-ai-reliability.test.ts
**Gate**: Full
**Done when**: REL-01 and REL-02 pass, no raw driver message can reach the manager, and the existing `business-ai-secretary` suite still passes unchanged.
**Status**: Complete. Ten database cases cover the resource path, the `id` guard, all four workflow mappings, the integration ticket path and the non-uuid regression guard. The verifier rebuilt the database from all 133 migrations and re-derived by probe: every `::uuid` is either database-sourced, guarded, reached only after a guard, mapped, or inside `prepare_integration`'s own handler — no unguarded model-to-uuid cast remains. Three mutations killed.

### T2 (lot P): Destructive operations, id lookup and honest status
**What**: Prompt rules for executing destructive work through the tool and resolving ids with `list`, plus a status rule that reports success when a later attempt succeeded.
**Where**: supabase/functions/_shared/business-ai
**Depends on**: None
**Tests**: agent.test.ts, http.test.ts
**Gate**: Quick
**Done when**: REL-03 through REL-07 pass and no existing assertion is weakened.
**Status**: Code and local gates complete; REL-06 and REL-07 verified. REL-03, REL-04 and REL-05 remain **Implementing**: the prompt rules are present and asserted, but a `toContain` proves the text exists, not that a model obeys it — production runs `48b08511 … 0abd500a` ignored a weaker version of the same rule. They close only on a live Telegram request. No existing assertion weakened.

### T3: Integration and acceptance
**What**: Merge both lots, run every gate, record independent verification.
**Where**: .specs/features/business-ai-reliability/validation.md
**Depends on**: S, P
**Tests**: Full suite plus the verifier
**Gate**: Build
**Done when**: All criteria locally verified and live behaviour separated from local evidence.
**Status**: Complete. 625 app/domain tests and 132 database tests pass; build, targeted ESLint, `validate_spec`/`validate_tasks`/`validate_state` exit 0 and the typecheck baseline is 50/50 with zero introduced. Independent verification PASS in `validation.md`: 5 of 8 criteria verified locally with `file:line` evidence, three flagged as live-only, six behaviour mutations killed across three rounds. Two of those rounds failed on gaps in the author's own work — a guard that missed the workflow and integration casts, then a shared handler that mislabelled integer and numeric columns as missing UUIDs — and both were closed by probe rather than by reading the commit. Accepted limitation: a date/time cast still surfaces PostgreSQL's own message (`22007`), outside REL-01's uuid scope. No live provider call and no Telegram message has been sent for this feature.
