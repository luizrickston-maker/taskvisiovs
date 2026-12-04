# Business AI secretary tasks

## Test Coverage Matrix

| Layer | Tests | Criteria |
| --- | --- | --- |
| Prompt and preload | Pure unit tests | SEC-01, SEC-04, SEC-06, SEC-07 |
| Database | Native scratch integration | SEC-02, SEC-03, SEC-05 |
| Regression | Existing suites unchanged | SEC-08 |

## Gate Check Commands

| Gate | Command |
| --- | --- |
| Quick | npm.cmd test -- business-ai engine routing agent history |
| Full | npm.cmd run test:db -- business-ai |
| Build | npm.cmd test; npm.cmd run test:db; npm.cmd run build; targeted lint and backend typecheck; frontend baseline comparison |

## Parallel Execution Contract

Three lots touch disjoint files, so they may run at the same time. The scratch database is a single shared database that is dropped and recreated on every run, so **only the SQL lot may run `test:db`**, and only one process at a time. Each lot runs only its own targeted tests; the orchestrator runs the full suite once after merging.

| Lot | Owner | Files it may touch |
| --- | --- | --- |
| S — SQL | agent S | `supabase/migrations/20261204000000_business_ai_secretary.sql`, `tests/db/business-ai-secretary.test.ts` |
| P — prompt | agent P | `supabase/functions/_shared/business-ai/agent.ts`, `agent.test.ts`, `routing.ts`, `routing.test.ts`, `engine.ts`, `engine.test.ts` |
| M — memory | agent M | `supabase/functions/_shared/business-ai/history.ts` (new), `history.test.ts` (new), `supabase/functions/business-ai/index.ts` |

Shared contract both S and P implement against, and neither may change unilaterally:

- Operation name: `caixa_summary`, dispatched inside `business_ai_command` before the resource check, the same way `catalog` and `workflow` are.
- `data` accepts `{}`, `{"date":"YYYY-MM-DD"}` or `{"from":"YYYY-MM-DD","to":"YYYY-MM-DD"}` with both keys present; anything else raises `caixa_summary accepts only date or from/to`.
- Response: `{ok:true, date, timezone, from, to, entradas, saidas, saldo, count_entradas, count_saidas, records, truncated}` with totals summed over every matching row, `records` limited to the earliest 100 and `truncated` true only when more rows matched.
- `date` is the single day when the window is one day (`{}`, `{"date":...}`, `{from:X,to:X}`) and `null` when the window spans more than one day, because `from` and `to` already carry it and duplicating `to` would read as "the" date.
- Scope is always `workspace_id = v_run.workspace_id`; read only, no write of any kind.
- Filter error message format: `Unknown filter field <field>; filterable fields: <a, b, c>`.

## Execution Plan

```text
T1 || T2 || T3 -> T4
```

## Task Breakdown

### T1 (lot S): Cash summary and self-explanatory filter errors
**What**: New migration adding `business_ai_caixa_summary` and the `caixa_summary` branch of `business_ai_command`, plus the filter error that names valid fields.
**Where**: supabase/migrations/20261204000000_business_ai_secretary.sql
**Depends on**: None
**Tests**: tests/db/business-ai-secretary.test.ts
**Gate**: Full
**Done when**: SEC-02, SEC-03 and SEC-05 pass on real PostgreSQL with RLS and scope enforced.
**Status**: Complete. Ten database cases cover the filterable-field message, the empty/date/range payloads, fifteen refused payloads plus a reversed range, foreign-workspace isolation in both directions, 150 rows yielding exactly 100 records with totals 750/300/450, no row mutated (`updated_at` byte-identical), direct-call read-only behaviour, idempotent replay, conflicting-command refusal and the owner/grant matrix. Totals are summed over every matching row, not the page.

### T2 (lot P): Schema disclosure, filter rule and cash preload
**What**: Field map and filtering rule in the system prompt, `caixa_summary` in the tool enum, and the preload matcher.
**Where**: supabase/functions/_shared/business-ai
**Depends on**: None
**Tests**: agent.test.ts, routing.test.ts, engine.test.ts
**Gate**: Quick
**Done when**: SEC-01 and SEC-04 pass without weakening existing routing assertions.
**Status**: Complete. SEC-01 asserts every advertised literal in `BUSINESS_SYSTEM`; the verifier re-derived all 65 advertised columns across the 9 resources against a database rebuilt from all 132 migrations and found 0 mismatches after `is_corporate` was dropped. SEC-04 asserts the preload as the first initial call, that a greeting attaches no tools and never calls execute or catalog, and that `Quais pendências do dia` still yields exactly `daily_pending`. `runAgent`'s history cap was raised to 24 turns with a regression test, because 12 runs are up to 24 turns. Existing routing assertions unchanged.

### T3 (lot M): Bounded deeper history
**What**: Extract history building into a pure module and raise depth from six runs at 6000 characters to twelve at 3000.
**Where**: supabase/functions/_shared/business-ai/history.ts
**Depends on**: None
**Tests**: history.test.ts
**Gate**: Quick
**Done when**: SEC-06 and SEC-07 pass and the ceiling stays at the value already in production.
**Status**: Complete. `history.ts` caps 12 runs, 3000 characters per side and a 72,000-character ceiling that drops the oldest turns first — the same ceiling today's 6 runs at 6000 already produced. Ordering, pairing, the null-response rule and six-run parity with the old inline builder are asserted, and a test on the `complete()` payload proves the oldest of twelve runs actually arrives.

### T4: Integration and acceptance
**What**: Merge the three lots, run every gate, record independent verification.
**Where**: .specs/features/business-ai-secretary/validation.md
**Depends on**: S, P, M
**Tests**: Full suite plus the verifier
**Gate**: Build
**Done when**: All criteria locally verified and live behaviour clearly separated from local evidence.
**Status**: Complete. 612 app/domain tests and 122 database tests pass; build, targeted ESLint, `validate_spec`/`validate_tasks`/`validate_state` exit 0 and the typecheck baseline is 50/50 with zero introduced. Independent verification PASS in `validation.md`: 8/8 criteria with `file:line` evidence, six behaviour mutations killed over three rounds, zero spec-precision gaps remaining. Two round-2 gaps were in the author's own SEC-04 wording — mutation verbs named but not implemented, and a third condition enforced but unstated — and were closed and re-derived rather than papered over. Known limitation, accepted: `business-ai/index.ts` `.limit(12)` is unasserted, because that file is the Deno entry point, was equally untested before this feature, and asserting a constant would not stop an edit back to 6. No live provider call, no Telegram message, no deployment.
