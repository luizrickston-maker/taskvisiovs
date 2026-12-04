# Business AI secretary Validation

**Date**: 2026-12-03
**Spec**: `.specs/features/business-ai-secretary/spec.md`
**Diff range**: `43659ee..be0e656` (6 commits: `3ff4d0e` spec, `d0dba94` prompt/preload, `9b5dea8` SQL, `4cd9acc` history, `15b8f52` advertise-only-filterable-fields + widen cash intent, `be0e656` make the cash preload match the spec it states)
**Verifier**: independent sub-agent — author ≠ verifier (this agent wrote none of the implementation, tests or spec; it only read, ran gates, re-derived against a local database, and mutated an isolated scratch worktree)

**Result**: PASS

> **Scope of this pass (iteration 3, the final allowed round).** SEC-04 only, plus two confirmations. SEC-01, SEC-02, SEC-03, SEC-05, SEC-06, SEC-07 and SEC-08 were **not** re-audited — their rows carry the citations established in earlier rounds and are re-confirmed only at the gate level (full suites re-run, 612 + 122 green). This report replaces the previous one and carries a single final verdict.

---

## Task Completion

| Task | Status | Notes |
| ---- | ------ | ----- |
| T1 (lot S) | ✅ Done | Unchanged across iterations 2 and 3; `tests/db/business-ai-secretary.test.ts` 10/10 green |
| T2 (lot P) | ✅ Done | `15b8f52` fixed the field map; `be0e656` fixed the cash-intent matcher and its spec text. SEC-01 and SEC-04 both verified this pass |
| T3 (lot M) | ✅ Done | Unchanged across iterations 2 and 3; `history.test.ts` 7/7 green |
| T4 (integration) | ✅ Done | All 8 gates green, both ranked gaps from the previous round verified closed, this report is the T4 evidence |

Bookkeeping note (not an acceptance criterion): `tasks.md` still records `**Status**: Pending` for T1–T4 and `spec.md`'s Requirement Traceability still reads `Pending` for SEC-01…SEC-08. The verifier is restricted to writing this file only, so those statuses were not edited.

---

## Spec-Anchored Acceptance Criteria

| Criterion (WHEN X THEN Y) | Spec-defined outcome + `file:line` evidence | Result |
| ------------------------- | ------------------------------------------- | ------ |
| **SEC-01** WHEN a request names a day, time or record name THEN the system prompt SHALL carry the real field names of the core resources and SHALL instruct the model to filter on those fields rather than list without a filter | Field map of 9 resources at `supabase/functions/_shared/business-ai/agent.ts:37`; filter rule at `supabase/functions/_shared/business-ai/agent.ts:38`; asserted verbatim at `supabase/functions/_shared/business-ai/agent.test.ts:9-24`. **Confirmed again this pass** by parsing the field map out of `agent.ts` at runtime and comparing all 9 resources against `information_schema.columns` (existence) and against the exact `v_hidden`/`v_blocked` filterability expression from `business_ai_command` (`supabase/migrations/20261204000000_business_ai_secretary.sql:119-121`, `:175-177`) on a database rebuilt from all 132 migrations: **65 advertised columns, 0 missing, 0 non-filterable — 0 mismatches**. `grep -c is_corporate` returns 0 on both `agent.ts` and `agent.test.ts`. All 9 resources present in `business_ai_catalog()` (`supabase/migrations/20261203003647_business_ai_autonomy.sql:61-88`). | ✅ PASS (observation 1 holds) |
| **SEC-02** WHEN the model filters on a field that does not exist THEN the database SHALL reject it with a message naming the filterable fields of that resource | `RAISE EXCEPTION 'Unknown filter field %; filterable fields: %',…` at `supabase/migrations/20261204000000_business_ai_secretary.sql:178` (guard `:173-179`); exact outcome asserted at `tests/db/business-ai-secretary.test.ts:70`, plus `:71-72`, `:76`, `:80-81`. Carried forward; re-confirmed by the green `test:db` suite. | ✅ PASS (carried forward) |
| **SEC-03** WHEN the user asks about the cash position THEN the executor SHALL offer a read-only `caixa_summary` returning exact entry, exit and balance totals for the workspace, scoped by the run's workspace and never mutating a row | `supabase/migrations/20261204000000_business_ai_secretary.sql:10-83` (totals `:59-66` with no LIMIT, records page `:67-75` with `LIMIT 100`, scope `:66`/`:74`, `SECURITY INVOKER` `:11`), dispatch `:141-142`; asserted at `tests/db/business-ai-secretary.test.ts:84-93`, `:104-119`, `:128-141`, `:174-185`, `:198-218`, `:223-239`, `:243-257`. Carried forward; re-confirmed by the green `test:db` suite. | ✅ PASS (carried forward) |
| **SEC-04** WHEN the input carries a cash-domain token (`caixa`, `saldo`, `movimentacao`, `extrato`), carries no mutation verb (24 named forms) **and** carries a current-position token (16 named forms) THEN `caixa_summary` SHALL be preloaded as an initial tool result, the same way `daily_pending` is | Spec predicate pinned at `.specs/features/business-ai-secretary/spec.md:37`. Code predicate at `supabase/functions/_shared/business-ai/routing.ts:35-40` — verb gate `:37`, domain gate `:38`, current-position gate `:39`; preload at `supabase/functions/_shared/business-ai/engine.ts:24`; execution before the first `complete()` at `supabase/functions/_shared/business-ai/agent.ts:58-68`. Assertions: `supabase/functions/_shared/business-ai/routing.test.ts:59-73` (6 positives, 9 negatives, plus the `isDailyPendingRequest` cross-check at `:74`), `engine.test.ts:24-39`, `engine.test.ts:21`. **Re-derived, not assumed:** the three token sets were parsed out of `spec.md:37` and out of `routing.ts:37-39` independently and compared as sets — domain **4 = 4 MATCH**, mutation verbs **24 = 24 MATCH**, current-position tokens **16 = 16 MATCH**, with zero members unique to either side; a 71-input sweep re-implementing the spec predicate literally from the parsed sets and diffing it against the real `isCaixaRequest` export produced **0 divergences**. All 17 named/collateral examples produce the outcome the spec claims (table below). | ✅ **PASS — both ranked gaps closed** |
| **SEC-05** WHEN `caixa_summary` receives a payload other than `{}`, a `date`, or a `from`/`to` pair THEN it SHALL refuse with a clear message instead of guessing | `supabase/migrations/20261204000000_business_ai_secretary.sql:30-57`; asserted at `tests/db/business-ai-secretary.test.ts:144-170` and `:267-297`. Carried forward; re-confirmed by the green `test:db` suite. | ✅ PASS (carried forward) |
| **SEC-06** WHEN a request needs earlier context THEN the executor SHALL load the twelve most recent completed runs in chronological order, each side capped at 3000 chars, total bounded to the production ceiling | `supabase/functions/_shared/business-ai/history.ts:6-8`, `:29`, `:32-33`, `:36`; fetch `supabase/functions/business-ai/index.ts:85-86`; turn cap `supabase/functions/_shared/business-ai/agent.ts:54`. Asserted at `history.test.ts:18-25`, `:27-32`, `:34-40`, `:42-53` and end-to-end through `complete()` at `agent.test.ts:89-98` (`toHaveLength(25)`, `turns[0]` = oldest of twelve). Carried forward; re-confirmed by the green unit suite. `index.ts:85` remains unasserted and is an **accepted** limitation — see below. | ✅ PASS (carried forward; fetch-side limitation accepted) |
| **SEC-07** WHEN history is built THEN the result SHALL keep user/assistant turns paired per run, oldest first, and SHALL never invent a turn for a run that has no response | `supabase/functions/_shared/business-ai/history.ts:28-36`; asserted at `history.test.ts:9-16`, `:55-61`, `:63-70`. Carried forward; re-confirmed by the green unit suite. | ✅ PASS (carried forward) |
| **SEC-08** WHEN the changes land THEN existing routing, daily-pending, tool-loop and configuration behaviour SHALL keep passing with no assertion weakened or removed | `git diff 43659ee..be0e656` contains **zero** removed `expect(` lines across the whole range (the only test-file deletions are two import lines, `agent.test.ts:1` and `routing.test.ts:1`). `be0e656` alone changed 3 files, +8/−2: one spec sentence, one regex alternation, six added assertions. Declared tests unchanged over the full range (+24 = +14 unit, +10 db). Full suites green: `npm.cmd test` 612/612, `npm.cmd run test:db` 122/122, including the pre-existing ROT-03/04 cases (`engine.test.ts:11-23`) and daily-pending cases (`routing.test.ts:55-57`). | ✅ PASS (carried forward) |

**Status**: ✅ All 8 ACs match the spec-defined outcome — 8/8, 0 spec-precision gaps, 0 ranked gaps.

---

## Re-check of the three observations

### Gap 1 (Blocker, from round 2) — mutation verbs — ✅ CLOSED

`supabase/functions/_shared/business-ai/routing.ts:37` now carries `crie|criar|exclua|excluir|apague|apagar|conclua|concluir|marque|marcar|pague|pagar|cancele|cancelar|registre|registrar|adicione|adicionar|atualize|atualizar|transfira|transferir|lanca|lancar` — 24 forms, byte-identical as a set to the 24 named at `spec.md:37`. Verified by running the real export:

| Input | Spec | Code |
| ----- | ---- | ---- |
| `excluir o caixa de hoje` | false | **false** ✅ |
| `pagar a conta do caixa hoje` | false | **false** ✅ |
| `transferir saldo para o caixa hoje` | false | **false** ✅ |
| `pague a conta do caixa` (round-2 negative) | false | **false** ✅ |

**Collateral damage check**: none. `quanto pagar de imposto` → **false** (it has no cash-domain token, so gate 2 rejects it before the widened verb list can matter — the verb widening cannot widen the positive set at all, because every verb is an *exclusion*). `pagar a conta do caixa hoje` → **false**. The verb gate only ever narrows, so adding forms can only turn positives into negatives; the sweep below confirms no positive regressed. Assertions at `routing.test.ts:69-71`.

### Gap 2 (Major, from round 2) — spec/code condition mismatch — ✅ CLOSED

Resolved by making the spec state all three conditions the code enforces. Read against `routing.ts:37-39`, the two artifacts describe the **same predicate**, with no unstated condition on either side:

| Condition | `spec.md:37` | `routing.ts` | Set comparison |
| --------- | ------------ | ------------ | -------------- |
| Cash-domain token | `caixa`, `saldo`, `movimentacao`, `extrato` (4) | `:38` — `caixa\|saldo\|movimentacao\|extrato` (4) | **MATCH**, 4 = 4, 0 unique to either side |
| No mutation verb | 24 named forms | `:37` — 24 forms | **MATCH**, 24 = 24, 0 unique to either side |
| Current-position token | 16 named forms | `:39` — 16 forms | **MATCH**, 16 = 16, 0 unique to either side |

Both sides require all three (AND); order differs only in presentation and cannot change the outcome. Every example the spec names produces the outcome the spec claims:

| Spec example | Spec claims | Code returns |
| ------------ | ----------- | ------------ |
| `como esta o caixa hoje` | qualifies | **true** ✅ |
| `qual o meu saldo` | qualifies | **true** ✅ |
| `me mostra o caixa` | qualifies | **true** ✅ |
| `fecha o caixa` | qualifies | **true** ✅ |
| bare `saldo` | qualifies | **true** ✅ |
| `pague a conta do caixa` | must not | **false** ✅ |
| `excluir o caixa de hoje` | must not | **false** ✅ |
| `transferir saldo para o caixa hoje` | must not | **false** ✅ |
| bare `caixa` | must not | **false** ✅ |
| `movimentacao de ontem` | must not | **false** ✅ |

Plus the coordinator's collateral case `quanto pagar de imposto` → **false** (no domain token). A 71-input sweep that re-implements the spec predicate literally from the sets parsed out of `spec.md:37` and diffs it against the real `isCaixaRequest` export reported **0 divergences**. Assertions at `routing.test.ts:64`, `:69-73`.

### Observation 1 — advertised vs filterable fields — ✅ STILL HOLDS

Re-derived from scratch this pass (not carried over): field map parsed out of `agent.ts`, compared against `information_schema.columns` and against the `v_hidden`/`v_blocked` filterability expression on a DB rebuilt from all 132 migrations. **9 resources, 65 advertised columns, 0 mismatches.**

### Observation 3 — `index.ts:85` unasserted — ✅ STILL RECORDED AS ACCEPTED

Recorded as a known, accepted structural limitation in the Limitations section below, with its reasoning. No assertion was invented for it.

---

## Discrimination Sensor

Isolated scratch only: `git worktree add --detach tmp/sensor-wt3 be0e656`, `node_modules` linked by directory junction, each mutation applied there, targeted suite run, file restored with `git -C tmp/sensor-wt3 checkout --`, junction removed, worktree removed. The real tree was never mutated; `git stash` was never used. Cap for this pass: 2 mutations.

| # | Mutation | File:line | Description | Killed? |
| - | -------- | --------- | ----------- | ------- |
| a | Infinitive verbs dropped from the exclusion list | `supabase/functions/_shared/business-ai/routing.ts:37` | Removed `excluir`, `pagar`, `transferir` (reverting the gap-1 half of `be0e656`) | ✅ Killed — `routing.test.ts:70` `expect(isCaixaRequest('pagar a conta do caixa hoje')).toBe(false)` got `true`; `:69` and `:71` fail on the same run (1 failed / 19 passed) |
| b | Current-position gate removed | `supabase/functions/_shared/business-ai/routing.ts:39` | `return /\b(…)\b/.test(text);` → `return true;` (reverting the gap-2 half of `be0e656`) | ✅ Killed — `routing.test.ts:72` `expect(isCaixaRequest('caixa')).toBe(false)` got `true`; `:73` (`movimentacao de ontem`) fails on the same run (1 failed / 19 passed) |

**Sensor depth**: 2/2 (cap for this pass)
**Sensor outcome**: 2 injected, 2 killed, 0 survived — ✅ PASS

**Isolation check**: `git status --porcelain` after cleanup shows only `?? .specs/features/business-ai-secretary/validation.md` (this report) and `?? tmp/…`; zero modified/added/deleted tracked files; `HEAD` still `be0e656` on `fix/business-ai-routing`; `git worktree list` shows only the main repo and the real checkout; `node_modules` intact (junction removed, not the target).

---

## Gates

| # | Gate | Command | Result |
| - | ---- | ------- | ------ |
| 1 | Unit suite | `npm.cmd test` | ✅ **612 passed** (60 files), 0 failed, 0 skipped |
| 2 | Database suite | `npm.cmd run test:db` | ✅ **122 passed** (11 files), 0 failed, 0 skipped |
| 3 | Build | `npm.cmd run build` | ✅ exit 0, `✓ built in 10.71s` |
| 4 | Targeted lint | `npx.cmd eslint supabase/functions/_shared/business-ai/` | ✅ exit 0, no findings |
| 5 | Backend types | `node scripts/check-business-ai-types.mjs "C:/Users/Luiz Rickston/taskvisiovs"` | ✅ `baseline: 50, current: 50, introduced: []` |
| 6 | Spec structure | `python3 …/scripts/validate_spec.py .specs/features/business-ai-secretary` | ✅ 0 errors, 0 warnings |
| 7 | Task structure | `python3 …/scripts/validate_tasks.py .specs/features/business-ai-secretary` | ✅ 0 errors, 0 warnings |
| 8 | Report backing | `python3 …/scripts/validate_state.py business-ai-secretary` | ✅ `validate_state: 0 error(s) across [business-ai-secretary]` (report present, verdict filled, `file:line` evidence present) |

**Gate summary**: 8 passed, 0 failed.

- **Test count before feature**: 598 unit + 112 db = 710
- **Test count after feature**: 612 unit + 122 db = 734
- **Delta**: +24 (+14 unit, +10 db); `git diff 43659ee..be0e656` shows 0 `it(` removed, 24 added
- **Skipped tests**: none
- **Failures**: none

---

## Code Quality

| Principle | Status |
| --------- | ------ |
| No features beyond what was asked | ✅ `be0e656` touched exactly the 3 files needed for the two ranked gaps |
| No unnecessary flexibility | ✅ Verb list is a pure widening of an existing exclusion gate; the spec change states conditions the code already enforced |
| Only touched files required for task | ✅ |
| Didn't "improve" unrelated code | ✅ `be0e656` did not touch SQL, history, preload plumbing or any other criterion's code |
| Matches existing patterns/style | ✅ |
| Tests map to ACs, non-shallow | ✅ `routing.test.ts:59-74` now asserts all 10 spec examples (6 positive, 4 negative from the spec, plus 5 pre-existing negatives) rather than only a subset |
| Spec-anchored outcome check | ✅ Spec predicate and code predicate compared as sets and swept over 71 inputs — identical |
| Per-layer coverage | ✅ Prompt/preload unit, database scratch integration, regression suites unchanged |
| Every test in scope maps to a requirement | ✅ No unclaimed new test |
| Documented guidelines followed | ✅ `C:\Users\Luiz Rickston\taskvisiovs\.claude\skills\tlc-spec-driven\references\validate.md` |

---

## Edge Cases

- [x] Field map equals the real, filterable column set for all 9 resources — re-derived, 65/65, 0 mismatches
- [x] All three previously-failing verb inputs now return false — `routing.test.ts:69-71`
- [x] Collateral check `pagar a conta do caixa hoje` false, `quanto pagar de imposto` false — `routing.test.ts:70`, verified directly
- [x] Bare `caixa` and `movimentacao de ontem` false; bare `saldo` true — `routing.test.ts:64`, `:72-73`
- [x] All five spec positives and five spec negatives produce the claimed outcome — table above
- [x] Pre-existing negatives (`Bom dia`, `Crie uma tarefa…`, `Liste dos clientes…`, `Pague a conta do caixa`) still negative — `routing.test.ts:65-68`
- [x] `isDailyPendingRequest('Como está o caixa hoje')` still false — `routing.test.ts:74`
- [x] Greeting path still attaches no tools and preloads nothing — `engine.test.ts:21`, `:30-35`
- [x] `Quais pendências do dia` yields exactly `[{operation:'daily_pending'}]` — `engine.test.ts:36-39`
- [x] SEC-02/03/05/06/07/08 edge cases carried forward, re-confirmed green by the full suites

---

## Ranked gaps

**None.** Both gaps raised in round 2 are verified closed by re-derivation, not by reading the commit message: gap 1 by running the three failing inputs through the real export, gap 2 by set-comparing the spec's token lists against the code's regexes and sweeping 71 inputs. Two fresh sensor mutations of each fix were killed.

---

## Limitations — local evidence vs. live behaviour

Everything above is **local evidence only**. All 8 gates were executed on this machine: 612 unit tests under Vitest/jsdom, 122 database tests against a scratch PostgreSQL (`taskvisiovs_scratch_test`) rebuilt from `tests/db/bootstrap.sql` + all 132 migrations in `supabase/migrations/` + `tests/db/seed.sql`, a Vite production build, ESLint over `supabase/functions/_shared/business-ai/`, a TypeScript diagnostic comparison against `C:/Users/Luiz Rickston/taskvisiovs`, and the three spec-driven validation scripts. The SEC-01 field-map claim was independently re-derived by parsing `agent.ts` at runtime and querying `information_schema.columns` and `business_ai_catalog()` on that same scratch database. The SEC-04 claim was independently re-derived by parsing the three token sets out of `spec.md:37` and out of `routing.ts:37-39` and comparing them, then calling the real `isCaixaRequest` export over 17 named examples and a 71-input sweep — none of it re-implemented the predicate from memory. **No live provider call was made**: every provider interaction in the suites is a stubbed `fetcher` (`supabase/functions/_shared/business-ai/engine.test.ts:7`), so real model behaviour, tool-call selection and prompt adherence are unverified. **No Telegram message was sent and no webhook was exercised**: `supabase/functions/business-ai/index.ts` was reviewed but never invoked over HTTP. **Nothing was deployed**: production project `gvjvwirlgzrmmeekpyzh` was not contacted, no `supabase db push` / functions deploy ran, and no migration was applied to any hosted database — the migration's behaviour on the hosted Postgres is inferred from the local replay only. No interactive UAT was performed (backend/executor feature, no user-facing UI flow).

**Observation 3 — accepted structural limitation.** `supabase/functions/business-ai/index.ts:85` (`.limit(12)`, together with `eq('status','completed')` and `order('created_at',{ascending:false})`) is the query half of SEC-06's "the twelve most recent completed runs", and it carries no assertion: no test references `business-ai/index`. This is **accepted**, not fixed, on the recorded reasoning — `index.ts` is the Deno entry point and was equally untested before this feature, and extracting the query into a helper solely so a test can assert the constant `12` would not stop someone editing the literal back to `6`. The build side, the per-side and total bounds, and the `runAgent` → `complete()` hop are all asserted (`history.test.ts:18-40`, `agent.test.ts:89-98`), so reverting `agent.ts:54` to a 12-turn cap *is* killed; only the fetch-side literal remains unguarded. The residual risk is therefore bounded to: someone editing `index.ts:85` back to `6` would halve history depth with every gate still green.

Finally, this report is the only file the verifier wrote; `tasks.md` and `spec.md` status columns still read `Pending`, and per the verifier's write restriction **no lessons were recorded via `scripts/lessons.py`** (a clean PASS carries no lesson under the skill's rules, so nothing is outstanding on that count).

---

## Summary

**Overall**: ✅ Ready

**Spec-anchored check**: 8/8 ACs matched spec outcome | 0 spec-precision gaps | 0 ranked gaps
**Sensor**: 2/2 mutations killed, 0 survived
**Gate**: 8 passed, 0 failed

**What works**: both round-2 gaps are closed and verified by re-derivation — the exclusion gate now carries all 24 verb forms the spec names and the three previously-failing inputs return false with no collateral damage, and the spec and the code state the identical three-condition predicate (4 domain tokens, 24 verbs, 16 current-position tokens, 0 members unique to either side, 71-input sweep clean). Observation 1 still holds (65/65, 0 mismatches across all 9 resources). Observation 3 remains recorded as an accepted structural limitation. All 8 gates green, both sensor mutations killed.

**Issues found**: none.

**Next steps**: update `tasks.md` and `spec.md` status columns (author-side; the verifier may not write them), then distill lessons if desired.
