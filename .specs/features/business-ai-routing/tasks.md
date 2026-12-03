# Business AI routing tasks

## Test Coverage Matrix

| Layer | Tests | Criteria |
| --- | --- | --- |
| Routing/config | Pure unit tests | ROT-01/02/03 |
| Database | Native scratch integration | DAY-02/03/04 and run telemetry privacy |
| Executor/provider | Mock provider and engine tests | ROT-04, DAY-01/05 |
| UI | DOM tests | OBS-01/02 |

## Gate Check Commands

| Gate | Command |
| --- | --- |
| Quick | npm.cmd test -- business-ai BusinessAIChannels AiAgentForm |
| Full | npm.cmd run test:db -- business-ai |
| Build | npm.cmd test; npm.cmd run test:db; npm.cmd run build; targeted lint and backend typecheck; frontend baseline comparison |

## Execution Plan

```text
T1 -> T2 -> T3 -> T4 -> T5 -> T6
```

## Task Breakdown

### T1: Routing and configuration
**What**: Deterministic tier, key/model choice and daily-summary intent.
**Where**: supabase/functions/_shared/business-ai/routing.ts
**Depends on**: None
**Tests**: Pure spec outcomes in routing.test.ts
**Gate**: Quick
**Done when**: ROT-01/02 and intended configuration resolution are covered.
**Status**: Complete. Fourteen routing cases and targeted lint pass. routing.test.ts asserts tiers for greetings/operations/complex greeting-prefixed requests, follow-up context, exact per-tier model/budget and shared key, explicit tier-key ownership/no fallback, disabled routing, retired/mismatched model refusal and missing/explicit agent behavior. All assertions map to ROT-01/02/03/04 or DAY-01; no existing assertions changed.

### T2: Daily pending and telemetry persistence
**What**: Read-only scoped summary with audited delegation plus run model metadata.
**Where**: supabase/migrations/20261203133929_business_ai_routing_and_daily_pending.sql
**Depends on**: T1
**Tests**: tests/db/business-ai-routing.test.ts
**Gate**: Full
**Done when**: DAY-02/03/04 and RLS boundaries pass real PostgreSQL tests.
**Status**: Complete. Five real PostgreSQL cases pass: exact empty/local date result; five-source due/overdue summary excluding done/future/foreign/personal rows; audit equality/count and conflict refusal; 100-row truncation with exact 115 total; actor/revoked/inactive/raw-delegate refusal. Assertions in business-ai-routing.test.ts map directly to DAY-02/03/04; metadata defaults [] and executor owner authenticated checked. No existing tests changed.

### T3: Provider and agent runtime
**What**: Catalog constraints, daily initial tool result, tier output budgets and actual token usage capture.
**Where**: supabase/functions/_shared/business-ai
**Depends on**: T2
**Tests**: Additive provider/agent integration tests
**Gate**: Quick
**Done when**: DAY-01/05 and ROT-04 payload outcomes pass without weakening existing assertions.
**Status**: Complete. 47 business-domain tests pass; five new runtime-routing cases assert daily result before generation, failed-read early refusal, actual catalog enum, no tools for greetings, exact output budgets/GPT-5 reasoning setting, real/zero/unknown usage and usage-before-output-limit failure. Existing failed-write/transport/budget tests remain unchanged. Targeted lint passes. All new tests map to DAY-01/05 or ROT-04.

### T4: Shared server wiring
**What**: Load default/explicit agent, resolve owned keys, persist route/usage and invoke daily read tool through same executor.
**Where**: supabase/functions/business-ai/index.ts
**Depends on**: T3
**Tests**: Testable engine integration and adapter typecheck
**Gate**: Quick
**Done when**: Both channels use the wired configuration, daily pending and actual execution metadata.
**Status**: Complete. Shared engine used by the existing app/Telegram deps.run; six new engine cases pass, 53 domain tests total. engine.test.ts asserts provider-request model and persisted model/tier/usage for three request levels, explicit/default resolver use, failed-request unknown usage and configuration refusal before provider spend. Daily result is a real initial delegated tool; schema catalog fetched only for operational requests, greeting drops business history/tools. Strict backend adapter typecheck passed after explicit null/header guards; existing transport tests remain unchanged. Contextual OK retains prior tool-capable tier and multi-step requests select complex. Assertions map to ROT-01..04, DAY-01/05; no unrelated tests.

### T5: Visible models and valid form configuration
**What**: Display actual run model/usage and add nano/retired-model validation to agent configuration.
**Where**: src/components/ai
**Depends on**: T4
**Tests**: DOM configuration and audit tests
**Gate**: Build
**Done when**: OBS-01/02 and complete regression/build gates pass.
**Status**: Complete. Full app/domain suite 592 passed, database 111 passed, build passed, backend strict typecheck passed. Frontend comparison 50 baseline / 50 current / zero introduced. UI tests assert actual model/tier/reason and zero/unknown usage, legacy absence, valid three-level shared-key payload, nano option and retired disabled option, incompatible/retired refusal. Radix mount behavior exposed silent clearing of incompatible saved models; persisted selections now remain visible until the user changes them, and empty synthetic changes cannot erase them. Ten focused UI tests pass, targeted lint passed. Explicit tier-label inheritance now says Chave principal. Desktop and 390px mobile checked with isolated demo data; width and scrollWidth match and form dialog scrolls inside the viewport. No provider call or real business write during tests. Assertions map only to OBS-01/02 and existing UI behavior; no existing assertion weakened.

### T6: Independent acceptance and handoff
**What**: Document local evidence, production observations, approved config change and pending activation.
**Where**: docs/business-ai-routing.md
**Depends on**: T5
**Tests**: Independent verifier plus isolated regression sensor
**Gate**: Build
**Done when**: All criteria locally verified; live requests/billing and publication clearly distinguished.
**Status**: Complete. Independent acceptance PASS in `validation.md`: all 11 criteria carry `file:line` evidence, three fix→re-verify rounds closed four evidence gaps plus one spec-precision gap, and nine behavior mutations were all killed. Gates re-run green — 598 app/domain tests, 112 database tests, build, targeted ESLint, `validate_spec`/`validate_tasks`/`validate_state` exit 0 and typecheck baseline 50/50 with zero introduced. docs/business-ai-routing.md records the exact production failure, approved configuration, local routing rules/budgets, scoped daily sources and honest usage/activation limits. No paid API or real Telegram test message sent; live provider calls, billing and publication stay outside local scope.

### Independent review follow-up

Reviewer confirmed two ROT-01 gaps: requests phrased as criar/monte um plano and multiple explicit actions without depois markers selected standard. Added intent rules and four regressions (three complex cases plus a plain service-plan lookup that stays standard). The independent verifier then ran three rounds: round 1 found `reason`, the OBS-02 cost copy, the daily_pending shape guard and the per-tier budgets unasserted; round 2 found the pinned `max_tokens` ceiling unasserted; round 3 confirmed all closed with two further mutations killed. The typecheck baseline comparison also caught an annotation in `AiAgentForm.tsx` that demanded the 17-element `as const` tuple, repaired in `ef512f6`.
