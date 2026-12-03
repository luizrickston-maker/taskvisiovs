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
**Status**: Pending

### T2 (lot P): Schema disclosure, filter rule and cash preload
**What**: Field map and filtering rule in the system prompt, `caixa_summary` in the tool enum, and the preload matcher.
**Where**: supabase/functions/_shared/business-ai
**Depends on**: None
**Tests**: agent.test.ts, routing.test.ts, engine.test.ts
**Gate**: Quick
**Done when**: SEC-01 and SEC-04 pass without weakening existing routing assertions.
**Status**: Pending

### T3 (lot M): Bounded deeper history
**What**: Extract history building into a pure module and raise depth from six runs at 6000 characters to twelve at 3000.
**Where**: supabase/functions/_shared/business-ai/history.ts
**Depends on**: None
**Tests**: history.test.ts
**Gate**: Quick
**Done when**: SEC-06 and SEC-07 pass and the ceiling stays at the value already in production.
**Status**: Pending

### T4: Integration and acceptance
**What**: Merge the three lots, run every gate, record independent verification.
**Where**: .specs/features/business-ai-secretary/validation.md
**Depends on**: S, P, M
**Tests**: Full suite plus the verifier
**Gate**: Build
**Done when**: All criteria locally verified and live behaviour clearly separated from local evidence.
**Status**: Pending
