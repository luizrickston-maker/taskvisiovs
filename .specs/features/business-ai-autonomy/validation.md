# Business AI Autonomy Validation

## Validation: PASS

Date: 2026-12-02 (America/Sao_Paulo).
Verifier: independent sub-agent; author differs from verifier.
Spec: `.specs/features/business-ai-autonomy/spec.md`.
Reviewed diff: initial `8d4670a..f9c00a2`; follow-up product code `401450d` plus uncommitted test additions, branch `feat/business-ai-autonomy`.

The normal gates pass. An independently reproduced selected-workspace isolation defect violated AUTO-02 at f9c00a2; the author corrected it during review and the verifier independently reran all 96 database tests successfully. Follow-up independently passes 35 targeted tests and 98 database tests. F2 is closed by direct discovery/expiry assertions. F3 is closed at the injected provider/tool protocol boundary by the additional ambiguity scenario; arbitrary live-model compliance remains an explicit limitation.

## Task completion

T1-T8 are marked Complete by the author. T1's indirect foreign-key correction passed re-verification; T8 acceptance evidence is complete at the locally tested boundaries (F2/F3 closed). No author tests were changed or weakened. All changed test files are additions (git diff numstat); no pre-feature test was removed.

## Spec-anchored acceptance evidence

Paths in this table refer to the reviewed real tree. Each entry names an actual assertion, rather than merely naming a test file.

| Criterion | Expected outcome | Evidence and assertion | Verdict |
| --- | --- | --- | --- |
| AUTO-01 | Discover resource schemas and execute CRUD with actor-owned identity | `tests/db/business-ai.test.ts:40` catalog ok and projects label; `:43` project field matches text/required/writable; `:44` id writable is false; `:45` operations equal list/create/update/delete; `:49` creation ok/corporate; `:52` persisted workspace/user; `:76` listed project matches created ID; `:80` persisted done result; `:83` deleted row count zero. | PASS |
| AUTO-02 | Reject forbidden fields/resources and every cross-workspace reference before writing | `tests/db/business-ai.test.ts:63` forbidden secret resource false; `:64` workspace override false; `:70` foreign client reference false; `:72` no persisted briefing; `:87` wrong actor rejects with 42501; `:173` false and exact Indirect reference outside workspace; `:175` persisted task count zero. | PASS after correction; F1 retained as history |
| AUTO-03 | Same-run retry reuses recorded result with no second mutation | `tests/db/business-ai.test.ts:60` project count exactly 1 after repeated call; SQL `supabase/migrations/20261203003647_business_ai_autonomy.sql:122` compares stored command and returns stored result. | PASS |
| AUTO-04 | Native tool requests run within budgets and real results reach final model turn | `supabase/functions/_shared/business-ai/agent.test.ts:27` parsed tool content equals `{ok:true,record:{id:'p1',project:'Film'}}`; `:26` final text equals actual expected result. | PASS |
| AUTO-05 | Provider/tool failure recorded and surfaced, not success | `supabase/functions/_shared/business-ai/agent.test.ts:33` failure text contains actual error despite provider saying Feito; `supabase/functions/_shared/business-ai/http.test.ts:21` stored response contains timeout and run invoked only once; provider HTTP 429 throws at `agent.test.ts:62`. | PASS |
| AUTO-06 | External invocation requires single-use function/body/workspace-bound ticket | `tests/db/business-ai.test.ts:118` wrong function rejects; `:119` wrong body rejects; `:121` identity exactly actor/workspace; `:122` second consume rejects; `:128` foreign target rejects. | PASS |
| AUTO-07 | Settlement persists payment/cash/allocation transactionally and avoids another payment | `tests/db/business-ai.test.ts:138` paid amount 100; `:140` repeat already_paid true; `:143` persisted cash exactly 100; `:144` allocation count exactly 1. Transaction and row lock at `supabase/migrations/20261203005145_business_ai_function_tickets.sql:82`. | PASS |
| TG-01 | Expiring one-use pairing code stored as hash | `tests/db/business-ai.test.ts:94` authenticated code-table access rejects 42501; `:97` consumed identity correct; `:98` second consume rejects; `:104` deliberately expires hash; `:106` consumption rejects Invalid or expired code; `:107` sender link count zero. | PASS |
| TG-02 | Invalid secret/non-private sender performs no business action | `supabase/functions/_shared/business-ai/http.test.ts:15` HTTP 401 and zero run calls; `:16` group/mismatched sender yields zero run calls. | PASS |
| TG-03 | Stored actor/workspace reaches shared agent | `supabase/functions/_shared/business-ai/http.test.ts:17` run called with bound actor, telegram:42, exact text, undefined agent despite spoofed incoming identity. | PASS |
| TG-04 | Telegram redelivery reuses persisted run without repeated actions | `supabase/functions/_shared/business-ai/http.test.ts:18` three deliveries, one run invocation and two send attempts after first delivery failure. DB run uniqueness is structural at `supabase/migrations/20261203003647_business_ai_autonomy.sql:15`. | PASS |
| TG-05 | Revoked/non-admin link cannot execute | `supabase/functions/_shared/business-ai/http.test.ts:19` no run after absent link or failed admin check; `tests/db/business-ai.test.ts:100` persisted link row count zero after revoke. | PASS |
| UI-01 | Business chat uses server and does not replay legacy tokens | `src/lib/business-ai-client.test.ts:7` returned text equals Criado after action-token stripping; `:8` server URL exact; `:9` posted action/input/request ID exact. Hook invokes that client at `src/hooks/useAI360Agent.ts:314`. | PASS |
| UI-02 | Channel state/pair/revoke/results visible without provider/bot secrets | `src/components/ai/BusinessAIChannels.test.tsx:17` exact Telegram deep link/code visible; `:22` revoke endpoint and disconnected state; `:29` stored error and ok:false visible. Adapter status explicitly selects safe fields at `supabase/functions/business-ai/index.ts:59`; no live secrets are returned. | PASS |

14/14 numbered criteria now have cited outcome evidence after correction and F2 additions. The separately listed ambiguity edge case now has an injected provider/tool scenario (F3); live provider semantics are not claimed. No spec-precision gap was found in the stated outcomes. Coverage completeness is distinct from normal tests passing.

## Ranked findings and fix tasks

### F1 — Major, CORRECTED: indirect FK targets escaped the run's selected workspace (AUTO-02)

`supabase/migrations/20261203003647_business_ai_autonomy.sql:206` loads referenced rows under actor RLS, but `:208-210` only verifies target rows carrying workspace_id or user_id. Targets such as process_steps carry process_id instead. An actor with access to both A and B can therefore create a task in A whose source_process_step_id belongs to a process in B. The operation returns ok=true and persists the cross-workspace link. Actor RLS alone cannot enforce the selected run workspace.

Independent reproduction on the unchanged implementation in detached scratch f9c00a2:

1. Use existing database test fixtures actor, ws=A, otherWs=B; add actor as admin of B.
2. Insert business_processes(workspace_id=B), then process_steps(process_id=that process).
3. Through command() bound to run A, create a corporate project in A.
4. Execute create/project_tasks with `{title:'cross workspace task', project_id:localProject.record.id, source_process_step_id:foreignStep.id}`.
5. Assert result.ok is false and persisted task count for foreignStep is zero.

Observed: first assertion fails, `expected true to be false`; the other 13 existing tests pass. The regression was added only to the scratch test at lines 38-48, never to the real implementation. This is not an unauthorized outsider data read; it is a breach of the explicit per-run workspace boundary for a multi-workspace actor.

Fix task: resolve indirect targets through their scoped parents before every create/update; reject unknown/unscoped references unless explicitly declared shared. Add this multi-workspace-actor regression and analogous indirect-reference cases. Done when the same operation returns ok=false and persists no cross-workspace link while valid same-workspace references remain usable.

Correction reviewed: `supabase/migrations/20261203003647_business_ai_autonomy.sql:216` checks child parent scope, with fail-closed rejection at `:229`. The new regression at `tests/db/business-ai.test.ts:166` recreates the multi-workspace actor and checks exact error and no persistence. Independently ran npm.cmd run test:db against this correction: 96/96 passed. Existing same-workspace process delegation and project task creation also remain green. No new implementation defect was observed in the correction.

### F2 - Minor, CLOSED: catalog/schema discovery and expired pairing directly asserted

Fix task: assert catalog resources and writable/hidden schema fields through the SQL executor; insert/expire a pairing code and assert consumption rejects and creates no link. Existing success and reuse tests do not prove expiry or discovery. This was a coverage gap, not a demonstrated runtime expiry bug. Follow-up: `tests/db/business-ai.test.ts:40`, `:43-45` assert catalog/field schemas/operations; `:106-107` assert expired consumption rejection and zero links. Independent database run: 98/98 passed. F2 is closed.

### F3 - Minor, CLOSED at protocol boundary: ambiguity lookup and clarification without mutation

Initial finding: `supabase/functions/_shared/business-ai/agent.ts:35` instructed the provider to query/ask on ambiguity, but no test constructed ambiguous named records and verified no arbitrary ID was mutated. The first follow-up assertion at `supabase/functions/_shared/business-ai/agent.test.ts:7` protects the exact prompt instruction only and was insufficient by itself.

Additional author scenario at `supabase/functions/_shared/business-ai/agent.test.ts:9` runs the actual runAgent loop with an injected provider and executor. A list operation returns two distinct clients named Joao; the injected provider consumes the actual tool response and asks which client to change. `:19` asserts the exact two-client clarification, `:20` asserts action operations equal only ['list'], and `:21` asserts one executor call. Independent targeted rerun: 35/35 passed. This closes the deterministic provider/tool scenario requested by F3: lookup results reach the provider, clarification reaches the caller, and no mutation is executed. It does not prove that an arbitrary live model will obey the instruction or prevent a model from choosing an arbitrary valid ID; live semantic compliance remains untested.

## Mandatory gates

Independently executed using the installed dependency junction; sandbox startup initially could not traverse external dependencies, then the authorized escalated rerun succeeded.

| Gate | Outcome |
| --- | --- |
| npm.cmd test | 49 files, 517 tests passed, zero failed/skipped |
| npm.cmd run test:db in detached scratch | 8 files, 95 tests passed, zero failed/skipped; local taskvisiovs_scratch_test only |
| npm.cmd run build | Passed; existing size/Browserslist warnings |
| node scripts/check-business-ai-types.mjs | Baseline 50, current 50, introduced [] |
| Targeted ESLint on business-ai shared modules, adapter, client and channel UI/tests | Passed |
| Backend adapter tsc with check.d.ts, bundler resolution, ES2022 and DOM | Passed |
| Independent added cross-workspace regression in scratch | 1 failed, 13 passed, demonstrating F1 |
| npm.cmd run test:db after author correction in real tree | 96 passed, zero failed/skipped, including exact cross-workspace regression |
| npm.cmd test -- business-ai BusinessAIChannels, follow-up at 401450d plus test additions | 6 files, 35 tests passed, zero failed/skipped; agent 11, channels 4, HTTP 11, integrations 3, tickets 3, client 3 |
| npm.cmd run test:db, follow-up at 401450d plus test additions | 8 files, 98 tests passed, zero failed/skipped; business-ai 16; local scratch database only |

Historical baseline counts derived from added test cases: app 488 -> 517 (+29); DB 82 -> 95 (+13). Follow-up DB total is 98 (+16 from baseline); app full-suite total is projected 519 (+31) from the two added agent tests, but the full app suite was not rerun during this follow-up; only 35 targeted tests were rerun. Prior full-suite/build/lint/typecheck and six-mutation results above remain historical evidence, not newly executed checks. Git numstat shows only new test files and no removed/modified pre-existing assertions. No remote APIs, bot, provider, deployment or production database were invoked.

## Discrimination sensor

P0-depth: six independent behavior mutations, each restored before the next, all in `business-ai-verifier-scratch` detached at f9c00a2. Existing tests alone ran against every mutant; the verifier regression was added only after all six mutations completed.

| Mutation | Target in reviewed code | Observed discriminating assertion | Outcome |
| --- | --- | --- | --- |
| M1 remove webhook-secret comparison | `supabase/functions/_shared/business-ai/http.ts:46` | TG-02 HTTP expected 401, actual 200 | KILLED |
| M2 remove private-chat condition | `supabase/functions/_shared/business-ai/http.ts:54` | TG-02 expected zero run calls, actual one | KILLED |
| M3 bypass cached/busy claim early return | `supabase/functions/_shared/business-ai/http.ts:31` | TG-04 expected one run, actual three; failure replay and busy checks also fail | KILLED |
| M4 remove already-paid guard | `supabase/migrations/20261203005145_business_ai_function_tickets.sql:84` | expected repeated.already_paid true, actual undefined | KILLED |
| M5 cash amount becomes amount+1 | `supabase/migrations/20261203005145_business_ai_function_tickets.sql:90` | persisted cash expected 100, actual 101 | KILLED |
| M6 remove ticket body equality | `supabase/migrations/20261203005145_business_ai_function_tickets.sql:59` | wrong-body consumption resolves instead of rejecting | KILLED |

Six injected, six killed by actual assertion failures, zero survivors. No stash was used. Real-tree tracked implementation remained unchanged throughout sensor execution. Baseline porcelain was empty; subsequent untracked tmp/business-ai-preview/, tmp/business-ai-desktop.png and tmp/edge-business-preview/ were explicitly reported by the orchestrator as concurrent preview work and are unrelated to this verifier. Only this report was intentionally added by the verifier to the real tree. Typecheck report rerun is byte-identical to its committed contents.

## Quality, edge cases and limits

Changes are confined to the declared feature and existing integration adapters. Native provider tools, bounded batches, actual error outcomes, body-bound tickets and transaction-scoped financial writes are supported by nontrivial tests. Budget exhaustion is asserted by `supabase/functions/_shared/business-ai/agent.test.ts:37` and `:41` (limited true, zero execute calls). Concurrent request refusal is asserted by `supabase/functions/_shared/business-ai/http.test.ts:22` (503, zero run calls). Ambiguity lookup/clarification is verified with injected provider/tool I/O at `agent.test.ts:19`, `:20` and `:21`; arbitrary live-provider compliance remains unverified as F3 describes.

Full per-layer coverage expectation remains limited: external adapters are typechecked rather than exercised with their actual entrypoints and injected local I/O. The ambiguity scenario tests the actual agent loop with injected provider/tool I/O, not live-model interpretation. Live provider and Telegram activation are deliberately out of scope; no visual UAT verdict is asserted here. Project guidelines: feature design and skill validate.md; existing project patterns applied.

Requirement traceability recommendation: all 14 numbered requirements, including corrected AUTO-02 and now-tested AUTO-01/TG-01, have supporting evidence and can be marked Verified; F2/F3 local acceptance evidence is now complete. No live-provider or deployment acceptance scope was added by this verifier. The verifier did not edit spec.md/tasks.md. Reusable lesson signal: indirectly scoped FK targets require parent workspace checks even when actor RLS succeeds. Only validation.md writes were authorized in the real tree, so lesson bookkeeping is deferred to the orchestrator.

Overall: PASS for the reviewed local implementation and injected integration boundaries. F1 was corrected and independently reverified; F2/F3 are closed by the additional assertions and ambiguity scenario. All 14 numbered criteria have evidence. Live-model ambiguity compliance, external entrypoint integration and visual UAT remain unverified limitations above. All normal gates and the mutation sensor passed, but they did not detect F1 until the new independent regression was added.
