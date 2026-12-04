# business-ai-reliability Validation

**Date**: 2026-12-04
**Spec**: `.specs/features/business-ai-reliability/spec.md`
**Diff range**: `5c97e6b..ce8a300` (6 commits: `38ccf03` spec, `0cbd566` SQL, `f591936` prompt/status, `a379461` workflow/integration guard, `3465483` limited + tool-only tests, `ce8a300` name the column and stop mislabelling other types)
**Verifier**: independent sub-agent — author ≠ verifier. Iteration 3, the final allowed round. The two Major gaps from iteration 2 were re-derived by re-running probes against a database built from all 133 migrations, not by reading the commit. Criteria REL-02…REL-08 were re-checked only for line-number drift, since `ce8a300` touched just the migration's `workflow` branch, the outer `EXCEPTION` clause and the DB test file.

**Result**: PASS

---

## Task Completion

| Task | Status | Notes |
| ---- | ------ | ----- |
| T1 (lot S): refuse non-UUID writes with an actionable message | ✅ Done | Every model-supplied uuid cast is now guarded and every refusal names a real column and a real resource. Generic handler removed, so non-uuid columns keep PostgreSQL's own type message. |
| T2 (lot P): destructive ops, id lookup, honest status | ✅ Done | Four prompt conjuncts asserted; `runFailed`'s four status shapes asserted; `limited → failed` asserted and discriminating. |
| T3: integration and acceptance | ✅ Done | All gates green, sensor 3/3 killed, isolation verified. |

---

## Iteration-3 re-verification

### Gap 1 (Major, iteration 2) — workflow message named neither column nor resource → **fixed**

The generic `EXCEPTION WHEN invalid_text_representation` handler is gone (`20261204120000_business_ai_reliability.sql:224-226` is `EXCEPTION WHEN OTHERS` only). In its place a pre-dispatch map validates the `workflow` payload at `:54-72`: values that already look like a uuid are skipped (`:60-61`), and only four key→resource rows are refused (`:62-67`), raising at `:69`.

Probes against a database built from all 133 migrations, through `business_ai_delegate`:

| Probe | Payload | Result | `22P02` / cast text |
| ----- | ------- | ------ | ------------------- |
| W1 | `settle_charge {id:'Marketing', amount:10}` | `{"ok":false,"code":"P0001","error":"Field id on client_charges expects a UUID id; use list to obtain it before writing."}` | **none** |
| W2 | `delegate_process {process_id:'Mateus', …}` | `{"ok":false,"code":"P0001","error":"Field process_id on business_processes expects a UUID id; use list to obtain it before writing."}` | **none** |
| W3 | `delegate_process {process_id:<valid uuid>, assigned_to_user_id:'Mateus'}` | `{"ok":false,"code":"P0001","error":"Field assigned_to_user_id on corporate_team expects a UUID id; use list to obtain it before writing."}` | **none** |
| W4 | `delegate_process {process_id:<valid>, assignee:<valid>, project_id:'Film'}` | `{"ok":false,"code":"P0001","error":"Field project_id on projects expects a UUID id; use list to obtain it before writing."}` | **none** |
| W5 | `settle_charge {id:<valid uuid>, amount:10}` | falls through the map, reaches the workflow, `{"ok":false,"code":"P0001","error":"Charge not available"}` — **no false refusal** | **none** |
| E2 | `import_project_plan {version, project, stages, work_calendar}` | `{"ok":true, …}` — the plan's top-level keys do not collide with the map, so no false refusal | **none** |

Every refusal now matches the spec's *"naming the column and the resource the id must come from"* and the `tasks.md:30` contract `Field <column> on <resource> expects a UUID id; use list to obtain it before writing.` Assertions at `tests/db/business-ai-reliability.test.ts:247` (`REFUSED_SETTLE_ID`, declared `:15`), `:252` (`REFUSED_PROCESS_ID`, `:16`), `:258` (`REFUSED_ASSIGNEE`, `:17`).

Coverage of every model→uuid cast, re-derived from the sources rather than assumed:

| Cast site | Guard |
| --------- | ----- |
| `business_ai_command` `p_command->>'id'` (`:125`, `:133`) | id guard `:120-137`, raise `:130` |
| `business_ai_command` `v_data->>v_key` (`:151`) | type-driven guard `:143-157`, raise `:156`, over every key in loop `:138-159` |
| FK block `v_data->>v_fk.col` (`:182`) | the v_data loop runs first over all keys; probe W-series and `business-ai-reliability.test.ts:191` show a well-formed uuid still reaches the FK check (`Referenced record not accessible`) |
| `v_target->>…` (`:195-201`) | `v_target` is a database row, never model input |
| scope literals (`:82-95`) | `v_run.workspace_id` / `auth.uid()` from the database |
| `business_ai_prepare_integration` (`:263`) | own handler `:264-266`, raise `:265` — probe R7 → `Field client_id on create-client-charge expects a UUID id; …` |
| `business_ai_workflow` `p_data->>'id' / 'process_id' / 'assigned_to_user_id' / 'project_id'` | the four map rows `:63-66`; probes W1–W4 |
| `import_project_plan` | casts only ids it generated itself; probe E2 `ok:true` |

No unguarded model→uuid cast remains.

### Gap 2 (Major, iteration 2) — non-uuid values mislabelled as missing UUIDs → **fixed**

With the generic handler removed, a non-uuid cast falls through to `EXCEPTION WHEN OTHERS` (`:224-226`) and keeps PostgreSQL's message for its real type:

| Probe | Payload | Result |
| ----- | ------- | ------ |
| M1 | `create project_tasks {title:'x', priority:'abc'}` (integer) | `{"ok":false,"code":"22P02","error":"sintaxe de entrada é inválida para tipo integer: \"abc\""}` — contains no `UUID` |
| M2 | `create project_tasks {title:'x', estimated_hours:'abc'}` (numeric) | `{"ok":false,"code":"22P02","error":"… tipo numeric: \"abc\""}` — contains no `UUID` |
| M3 | `create pj_caixa_transacoes {tipo,descricao,valor:'abc'}` (numeric) | `{"ok":false,"code":"22P02","error":"… tipo numeric: \"abc\""}` — contains no `UUID` |

Asserted by `tests/db/business-ai-reliability.test.ts:261-269`: `expect(numeric.ok).toBe(false)` (`:266`), `expect(numeric.code).toBe('22P02')` (`:267`), `expect(numeric.error).not.toContain('UUID')` (`:268`). Mutant (a) below confirms the assertion discriminates.

### Observation 3 (date/time `22007`) — recorded, not fixed, out of scope on purpose

Probe D1 `create project_tasks {title:'x', deadline:'not-a-date'}` → `{"ok":false,"code":"22007","error":"sintaxe de entrada é inválida para tipo date: \"not-a-date\""}`. SQLSTATE `22007` is `datetime_field_overflow`, not `invalid_text_representation`, so neither the resource guard nor the `WHEN OTHERS` clause translates it, and the raw pt-BR text reaches the manager. REL-01's WHEN clause is scoped to **uuid columns**, so this is a known, accepted leak recorded in the limitations paragraph below rather than a criterion gap — widening it would change the spec, not close a gap.

---

## Spec-Anchored Acceptance Criteria

| Criterion (WHEN X THEN Y) | Spec-defined outcome | `file:line` + assertion | Result |
| ------------------------- | -------------------- | ----------------------- | ------ |
| **REL-01** WHEN a write carries a non-UUID value in a uuid column THEN the executor SHALL refuse it with a message **naming the column and the resource**, and SHALL never surface a raw database cast error | `Field <column> on <resource> expects a UUID id; use list to obtain it before writing.`; no raw driver message on any uuid path | Resource path: `migration:120-137` (raise `:130`) and `:143-157` (raise `:156`). Workflow path: `migration:54-72`, rows `:63-66`, raise `:69`. Integration path: `migration:262-266`, raise `:265`. Assertions: `business-ai-reliability.test.ts:247` (`REFUSED_SETTLE_ID` `:15`), `:252` (`REFUSED_PROCESS_ID` `:16`), `:258` (`REFUSED_ASSIGNEE` `:17`), `:86,102,105,111,129,200,228` for the resource path, `:279` `rejects.toThrow('Field client_id on create-client-charge expects a UUID id; …')`, `:34-39` `toMatchObject({code:'P0001'})` + `expect(result.code).not.toBe('22P02')` at `:39`. Probes W1–W4, R1, R7 all `P0001` with no cast text; probes M1–M3 confirm non-uuid columns keep their own type | ✅ PASS |
| **REL-02** WHEN a refusal names an identifier THEN the model SHALL correct itself next round using `list` on the named resource | Refusal names column + resource + `list`; a following `list` yields the id and the retry writes | `business-ai-reliability.test.ts:195-221` — `:200` refusal, `:203` `list corporate_team` returns the `Mateus` record, `:216` `created.record.assigned_to === mateus`, `:220` row persisted | ✅ PASS (executor-level; model obedience is live-only) |
| **REL-03** WHEN the manager asks to cancel/delete/exclude THEN the executor SHALL run the tool in that same turn, AND the prompt SHALL forbid `[REQUEST_DELETE: ...]` and state every operation passes through the tool | Prompt states both bans; tool runs same turn | Prompt `agent.ts:41-43`; assertions `agent.test.ts:102-107` — same-turn rule (`:102`), confirmation ban (`:103`), `[REQUEST_DELETE: ...]` (`:104`), written-intent ban (`:105`), `Todas as operacoes devem passar pela ferramenta` (`:107`) | ⚠️ **Spec-precision gap** — all four text conjuncts asserted; "same turn" execution is model behaviour, live-only |
| **REL-04** WHEN the manager confirms a pending destructive request THEN the executor SHALL execute rather than ask again | Prompt rule present and asserted | `agent.ts:44`; `agent.test.ts:106` `toContain('Se o gestor ja confirmou, execute na hora, sem perguntar de novo')` | ⚠️ **Spec-precision gap** — text asserted; model obedience is live-only |
| **REL-05** WHEN a request names a client/collaborator/record needing an id THEN the prompt SHALL require `list` before declaring missing data and SHALL forbid "unavailable when it can be queried" | Both prompt clauses present and asserted | `agent.ts:45`; `agent.test.ts:110` (`resolva o id com list antes de dizer que o dado falta`), `:111` (`nunca diga que um valor esta indisponivel quando pode ser consultado`) | ⚠️ **Spec-precision gap** — text asserted; model obedience is live-only |
| **REL-06** WHEN operations ultimately succeeded after an earlier refusal THEN the answer SHALL present the successful outcome, the run SHALL NOT be failed, and the refused attempt SHALL stay visible in action history | Not failed; model's own answer preserved; refusal still in `actions` | `agent.ts:56-60` (`runFailed`), `:90` (answer kept when `runFailed` is false); `agent.test.ts:119-136` — `:131` `text === 'Tarefa criada para Mateus.'`, `:132` `runFailed(...) === false`, `:133-135` actions length 2 with `actions[0].result.ok === false`; `http.test.ts:36-41` `finish(...,false)` → `index.ts` maps to `status:'completed'`; history `business-ai-reliability.test.ts:95` | ✅ PASS |
| **REL-07** WHEN a run ends with no successful result after its last failure, **or cannot produce an answer**, THEN it SHALL be reported failed | Failed on both clauses | Failure shapes: `agent.test.ts:137-150`, `http.test.ts:42-53`. No-calls is not failed: `agent.test.ts:152-158`, `http.test.ts:54-59`. **"Cannot produce an answer"**: `http.test.ts:60-65` `runResult(...,[action('c1',true)],true)` → `expect(finish).toHaveBeenCalledWith('telegram:42','Limite de operacoes atingido.',true)`, driven by `agent.ts:57 if (limited) return true` and `http.ts:35 runFailed(result.actions,result.limited)`; `run`-throws path `http.ts:39 finish(...,true)` | ✅ PASS |
| **REL-08** WHEN the above lands THEN routing, cash, history, daily-pending and configuration behaviour SHALL keep passing with no assertion weakened or removed | All pre-existing suites green; zero assertion deletions | `git diff --numstat 5c97e6b..ce8a300 -- '*.test.ts'` → `61 1 agent.test.ts`, `40 0 http.test.ts`, `283 0 business-ai-reliability.test.ts`; the single `-` line is the import at `agent.test.ts:2`. `npm.cmd test` → **625 passed (60 files)**; `npm.cmd run test:db` → **132 passed (12 files)** incl. secretary 10/10, routing 6/6, `business-ai` 17/17 | ✅ PASS |

**Status**: ✅ All 8 ACs covered — 5 matched the spec-defined outcome, 3 flagged as spec-precision gaps because the spec's outcome is model behaviour that no local test can settle.

---

## Discrimination Sensor

Isolated scratch: `git worktree add --detach …/taskvisiovs-sensor HEAD` (= `ce8a300`) with a `node_modules` junction into `C:\Users\Luiz Rickston\taskvisiovs\node_modules`. The real tree was never mutated and never stashed. Junction deleted first, worktree directory removed, `git worktree prune` run, scratch database dropped. Post-run `git status --porcelain` = **26 lines** (25 pre-existing `?? tmp/**` entries plus this `validation.md`) — identical to the pre-sensor baseline; `git diff --stat ce8a300` is empty (zero tracked modifications).

| # | Mutation | Target | Gate run | Killed? |
| - | -------- | ------ | -------- | ------- |
| a | Restored a generic `EXCEPTION WHEN invalid_text_representation` handler that rewrites the error to the UUID wording | `20261204120000_business_ai_reliability.sql:224-226` | `npm run test:db -- business-ai` | ✅ **Killed** — 1 failure: `REL-01: a non-uuid column keeps its own type message instead of a UUID hint`, `expected 'P0001' to be '22P02'` |
| b | Dropped the `settle_charge`/`id` row from the workflow map | `20261204120000_business_ai_reliability.sql:63` | `npm run test:db -- business-ai` | ✅ **Killed** — 1 failure: `REL-01: a workflow cast names the column and the resource`, `expected {ok:false,code:'22P02'} to match {ok:false,code:'P0001'}` |
| c | Changed one mapped resource name `client_charges` → `clients` | `20261204120000_business_ai_reliability.sql:63` | `npm run test:db -- business-ai` | ✅ **Killed** — 1 failure: `expected {ok:false,code:'P0001'} to match {ok:false,code:'P0001'}` with a differing message, proving the assertion pins the **resource name**, not just the SQLSTATE |

**Sensor tally**: 3/3 killed, 0 survived.

---

## Code Quality

| Principle | Status |
| --------- | ------ |
| Minimum code | ✅ — 19 added lines in the migration, all of them the pre-dispatch map; the 10-line generic handler was deleted rather than layered on |
| Surgical changes | ✅ — `ce8a300` touches exactly 2 files, both in the lot contract |
| No scope creep | ✅ — no routing/cash/history change, no confirmation workflow, spec untouched |
| Matches patterns | ✅ — the map raises through the same `RAISE EXCEPTION … ERRCODE P0001` path as the resource guard, so the refusal is recorded as a normal `{ok:false}` action row (`migration:227`) inside `business_ai_command`, as `tasks.md:31` requires |
| Spec-anchored outcome check | ✅ — `business-ai-reliability.test.ts:247,252,258` assert the exact column-and-resource strings the spec demands; `:267-268` assert the real SQLSTATE and the absence of `UUID` |
| Per-layer coverage expectation | ✅ — resource, workflow and integration paths each have a dedicated case; non-uuid columns have their own case |
| Every test maps to a spec requirement | ✅ — all 10 tests in the new file carry a `REL-0x` prefix or the `tasks.md:30` contract string |
| Documented guidelines followed | ✅ — `…/tlc-spec-driven/references/validate.md` (evidence-or-zero, spec-anchored outcome check, scratch-only sensor) |

---

## Edge Cases

- [x] Malformed `id` on update/delete → named refusal, record untouched (`business-ai-reliability.test.ts:98-114`).
- [x] Malformed data column on create/update → named refusal, no write (`:117-134`).
- [x] Workflow `id` / `process_id` / `assigned_to_user_id` / `project_id` malformed → refusal naming **both** the column and the resource (probes W1–W4; `:243-259`).
- [x] Well-formed uuid on a mapped key is **not** falsely refused (probe W5 → `Charge not available`).
- [x] `import_project_plan` payload is not falsely refused by the map (probe E2 → `ok:true`).
- [x] Integration target malformed → refusal naming column and function (probe R7; `:271-281`).
- [x] Non-uuid column keeps its own type message (probes M1–M3; `:261-269`).
- [x] Well-formed uuid still writes, updates and deletes (probes R4–R6).
- [x] FK path still reached by a well-formed uuid (`migration:170-209`, cast `:182`; `business-ai-reliability.test.ts:191`).
- [x] Unknown / Forbidden field wording unchanged (`migration:105-111` for the filterable list; `business-ai-reliability.test.ts:162-193`).
- [x] Previous release preserved: `caixa_summary` dispatch (`migration:73-74`) and `Unknown filter field …; filterable fields: …` (`migration:110`) re-derived against the running function; `business-ai-secretary` 10/10.
- [x] `limited → failed` asserted and discriminating (`http.test.ts:60-65`).
- [ ] **Date/time casts still surface raw pt-BR text** — probe D1, `code 22007`. Accepted, out of REL-01's uuid scope, recorded in Limitations.
- [ ] **Scalar `data` on a workflow** now yields `{"code":"22023","error":"não é possível chamar jsonb_object_keys para um escalar"}` (probe E1) because the map calls `jsonb_object_keys` before the workflow runs. It is caught and returned as `{ok:false}`, so nothing escapes, and the tool schema declares `data` as an object — recorded as a minor observation, not a criterion gap.

---

## Gates

| Gate | Command | Result |
| ---- | ------- | ------ |
| Unit tests | `npm.cmd test` | ✅ **625 passed** (60 files), 0 failed |
| DB tests | `npm.cmd run test:db` | ✅ **132 passed** (12 files), 0 failed |
| Build | `npm.cmd run build` | ✅ `✓ built in 10.44s` |
| Lint (targeted) | `npx.cmd eslint supabase/functions/_shared/business-ai/ tests/db/business-ai-reliability.test.ts` | ✅ exit 0, no findings |
| Backend types | `node scripts/check-business-ai-types.mjs "C:/Users/Luiz Rickston/taskvisiovs"` | ✅ `baseline: 50, current: 50, introduced: []` |
| Spec validator | `validate_spec.py` | ✅ 0 errors, 0 warnings |
| Tasks validator | `validate_tasks.py` | ✅ 0 errors, 0 warnings |
| State validator | `validate_state.py business-ai-reliability` | ✅ 0 errors — verdict read as `pass` with `file:line` evidence present |

**Gate tally**: 8 passed, 0 failed.

**Test count before feature**: 612 unit / 122 db (derived from `git diff 5c97e6b..ce8a300`: `agent.test.ts` 14 → 21 `it(`, `http.test.ts` 11 → 17, `business-ai-reliability.test.ts` 0 → 10).
**Test count after feature**: 625 unit / 132 db. **Delta**: +13 unit, +10 db, **0 deleted** (the only removed line in any test file is the import at `agent.test.ts:2`).
**Skipped tests**: none. **Failures**: none.

---

## Requirement Traceability Update

Not applied. The verifier's write scope is restricted to this file, so `spec.md`'s traceability rows (currently all `Pending`) were left untouched. With REL-01…REL-08 locally verified they can now be promoted to `Verified` by whoever owns `spec.md`, except that REL-03/04/05 rest on prompt text whose behavioural half is only confirmable live.

---

## Summary

**Overall**: ✅ Ready

**Spec-anchored check**: 5/8 ACs matched the spec-defined outcome (REL-01, REL-02, REL-06, REL-07, REL-08); 3 spec-precision gaps flagged (REL-03/04/05, live-only halves).
**Sensor**: 3/3 mutations killed, 0 survived.
**Gate**: 8 passed, 0 failed.

**What works**: uuid refusals on the resource, workflow and integration paths all name a real column and a real resource (probes W1–W4, R1, R7); non-uuid columns keep their own type message (M1–M3); no unguarded model→uuid cast remains; the FK path, `caixa_summary`, the filterable-fields message and well-formed writes are untouched; `runFailed`'s four status shapes and `limited → failed` are asserted and discriminating.

**Issues found**: none against the criteria. Two known, accepted items are recorded in Limitations (date/time `22007`; scalar `data` → `22023`).

**Next steps**: promote REL-01, REL-02, REL-06, REL-07, REL-08 to `Verified` in `spec.md`; leave REL-03/04/05 at `Implementing` until a live Telegram request confirms model behaviour.

---

## Limitations — local evidence vs. what only a live Telegram request can settle

Everything above is local evidence: the unit and DB suites ran on this machine, and every probe ran against a PostgreSQL instance built from all 133 migrations in this checkout through `business_ai_delegate` / `business_ai_prepare_integration`, the same entry points production uses. Nothing touched `gvjvwirlgzrmmeekpyzh`; there was no deploy, no push and no state-changing git command. The sensor ran in a disposable worktree that has been removed, and `git status --porcelain` still matches the pre-sensor baseline.

**Can only be settled by a live Telegram request** — a prompt string assertion proves the text is in `BUSINESS_SYSTEM`, not that a model obeys it:

- **REL-02** — that the model, not the test harness, performs the corrective `list` round after a refusal. The test performs that round itself.
- **REL-03** — that the model actually issues `delete` in the same turn instead of emitting `[REQUEST_DELETE: ...]` across turns, which is what production runs `48b08511 … 0abd500a` did despite an older, weaker version of the same rule. All four prompt conjuncts are asserted (`agent.test.ts:102-107`); the behaviour is not.
- **REL-04** — that answering "Cancele" / "Yes" / "Sim" causes an actual `delete` rather than a second confirmation request.
- **REL-05** — that "crie uma cobrança para o cliente X" triggers `list` before the model claims the data is missing (production failure #3).
- **REL-06** — that on a real run the manager's thread shows the recovered outcome and the run is stored as `completed`, not `failed`.
- **REL-07** — that a real truncated/timed-out run is stored as `failed`, and that the four status shapes hold on live traffic rather than on the synthetic `AgentResult` objects the unit tests build.

Also live-only: whether the model and tier configured in `business-ai-routing` respond to these rules at all, and whether the workflow and integration refusal paths are reachable from real traffic (locally they are — `BUSINESS_TOOL.parameters.properties.workflow.enum` and the `function_name` enum both expose them).

**Known, accepted leak (recorded so it is not silently forgotten):** date/time columns are outside REL-01's uuid scope. Probe D1 — `create project_tasks {title:'x', deadline:'not-a-date'}` — returns `{"ok":false,"code":"22007","error":"sintaxe de entrada é inválida para tipo date: \"not-a-date\""}`, raw pt-BR driver text, because `22007` is `datetime_field_overflow` and neither the resource guard nor `EXCEPTION WHEN OTHERS` (`migration:224`) translates it. Fixing it would mean widening REL-01 beyond uuid columns, which changes the spec rather than closing a gap, so it is deliberately left open.

**Minor, accepted:** probe E1 — `workflow` with a scalar `data` — returns `{"code":"22023","error":"não é possível chamar jsonb_object_keys para um escalar"}`. It is caught and returned as `{ok:false}` so nothing escapes the function, and the tool schema declares `data` as an object; the only change from before `ce8a300` is that the message is now PostgreSQL's rather than the workflow's own.

One self-check against the skill's closing step: the only signal in this report is the three spec-precision gaps (REL-03/04/05) and the two accepted observations above. No lesson was recorded via `lessons.py` because the verifier's write scope for this run is restricted to `validation.md`.
