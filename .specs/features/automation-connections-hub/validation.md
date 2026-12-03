# Automation Connections Hub Validation

**Date**: 2026-12-03 (America/Sao_Paulo)
**Diff range**: `9527ca4..3b16aea`
**Verifier**: independent `verify_canva_hub` agent; author and verifier are separate.
**Result**: PASS for the local implementation. Production activation and live Canva authorization remain pending.

## Task Completion

T1 through T6 are implemented and committed. T7's documentation and local gates are complete; this report supplies its independent acceptance gate. The later configuration-removal fix (`3b16aea`) is included in this review. Traceability labels in spec.md still require the orchestrator's final bookkeeping update; they do not replace the evidence below.

## Spec-Anchored Acceptance Criteria

| Criterion | Expected outcome and evidence | Result |
| --- | --- | --- |
| HUB-01 | Separate named regions and Canva before Frame.io. `src/pages/PJ/AutomacoesPage.test.tsx:89` asserts setup in the catalog, `:90` excludes execution from it, `:91` and `:92` require both execution controls in workflows. `src/components/automacoes/ConnectionsCatalog.test.tsx:13` asserts the first article heading is Canva. | PASS |
| HUB-02 | Combined type and normalized search. `src/components/automacoes/ConnectionsCatalog.test.tsx:22` asserts one MCP article, `:23` excludes native Frame.io, `:25` finds Canva for CRIAÇÃO, `:27` requires the empty result for Frame.io under MCP, and `:30` finds Frame.io after choosing native. | PASS |
| HUB-03 | Empty results and clearing all filters. `src/components/automacoes/ConnectionsCatalog.test.tsx:38` asserts zero articles; `:40` requires two restored entries, `:41` an empty query and `:42` Todas pressed. | PASS |
| HUB-04 | Unconfigured Canva remains pending with truthful, named setup and no secret inputs. `src/components/automacoes/CanvaConnectionCard.test.tsx:22` asserts pending and no Connect button. `src/components/automacoes/ConnectionsCatalog.test.tsx:50` asserts the exact official MCP URL, `:51` individual authorization, `:52` inactive wording, `:53` the official guide, and `:54`/`:55` no text/password fields. | PASS |
| HUB-05 | Frame.io remains native with its previous states, independent of Canva. `src/components/automacoes/ConnectionsCatalog.test.tsx:15` requires Integração nativa and `:16` its controls. `src/pages/PJ/AutomacoesPage.test.tsx:100` keeps Canva setup available during Frame.io loading. Existing `src/components/automacoes/FrameioConnectionCard.test.tsx:43`, `:50`, `:58`, `:66` and `:73` assert disconnected, connected, reconnect, loading and failure outcomes. | PASS |
| HUB-06 | Both forms, exact payloads, projects and errors survive the reorganization. `src/pages/PJ/AutomacoesPage.test.tsx:196` asserts client_structure payload; `:218` asserts video_project payload. `:154`/`:155` and `:169`/`:170` hide forms while loading/disconnected. `:319`/`:320`/`:321` assert the project list; `:303` and `:338` assert client/project failures. `:94` preserves workflows when MCP filters the catalog. | PASS |
| HUB-07 | Non-admin denial. `src/pages/PJ/AutomacoesPage.test.tsx:108` requires Sem acesso; `:109`/`:110` exclude setup and catalog and `:111`/`:112`/`:113` exclude connection/execution controls. | PASS |
| HUB-08 | Named controls, one mobile column and bounded scrolling dialog. `src/components/automacoes/ConnectionsCatalog.test.tsx:24` requires the named searchbox; `:49` requires the named dialog. `src/components/automacoes/ConnectionsCatalog.tsx:60` wraps controls and `:71` changes the grid at md; `src/components/automacoes/CanvaSetup.tsx:9` bounds and scrolls the dialog. Local browser predicate `tmp/automation-hub-preview/check-ui.mjs:32` rejects viewport overflow. Recorded browser evidence: viewport and scrollWidth both 390, one 358px column, dialog x=16..374, height 564 and overflow=auto. Desktop/mobile screenshots were inspected by the author; this is local demo evidence, not human UAT or real OAuth. Persisted values are in browser-evidence.json. | PASS (DOM and local browser) |
| MCP-01 | Server-owned ten-minute state, real S256 challenge, actor binding and no verifier/secret exposure. `supabase/functions/_shared/mcp/handler.test.ts:29` asserts S256, `:31` exact actor/state hash/expiry, `:34` the calculated challenge, `:35` secret/verifier exclusion. `supabase/functions/_shared/mcp/canva.test.ts:35` asserts discovered official metadata; `:37` rejects an altered host. | PASS |
| MCP-02 | Refuse missing identity/admin, wrong actor/workspace, expired or replayed state before exchange. `supabase/functions/_shared/mcp/handler.test.ts:38`/`:40` require 401/403; `:48` excludes token/persistence calls for invalid/expired states; `:59` requires 400 on replay. `tests/db/mcp-connections.test.ts:24`/`:25` require zero rows for wrong user/workspace, `:27` disallows second consumption and `:32` excludes expired state. Adapter inspection confirms getUser and current is_workspace_admin checks before the handler resolves an actor. | PASS |
| MCP-03 | Exchange with client credentials and original verifier, then initialize/notify/list actual paginated tools over JSON or SSE before connected. `supabase/functions/_shared/mcp/handler.test.ts:56` asserts client credentials/verifier and `:57` the persisted discovered tools. `:67` excludes persistence on discovery failure. `supabase/functions/_shared/mcp/canva.test.ts:16` asserts both tool results for JSON and SSE, `:18` the complete method order, `:19` page cursor and `:21` session/protocol/auth headers. Token endpoint/body/expiry are asserted at `:42`/`:43`. | PASS |
| MCP-04 | Service-only storage with correct persisted identity and safe status projection. `tests/db/mcp-connections.test.ts:39` asserts user/workspace/provider/tokens/tools; `:46` asserts both tables have RLS, and `:48`/`:49`/`:50`/`:51` require 42501 for anon/authenticated table/RPC access. `supabase/functions/_shared/mcp/handler.test.ts:71` asserts the entire safe status payload without credential fields. | PASS |
| MCP-05 | Actual recheck, exclusive lease, refresh rotation before discovery, failure redaction and stale-update refusal. `supabase/functions/_shared/mcp/handler.test.ts:78` asserts lease identity, `:79` refresh grant, `:80` persisted rotated credentials, `:81` discovered tools, `:85` concurrent refusal/no exchange, `:88` reconnect on revoked authorization and `:94` rotation survives MCP failure. `tests/db/mcp-connections.test.ts:58` requires only one lease, `:60` excludes stale revision writes. `supabase/functions/_shared/mcp/canva.test.ts:25` asserts a readable provider refusal without response-secret leakage. | PASS |
| MCP-06 | Scoped deletion, no callback resurrection and disconnected UI state. `tests/db/mcp-connections.test.ts:67` refuses completion after disconnect; `:68` exactly preserves other actor/workspace rows and `:69` requires pending rows gone. `supabase/functions/_shared/mcp/handler.test.ts:99` requires disconnected and `:100` asserts the scoped actor. `src/hooks/useCanvaConnection.test.tsx:35` requires the disconnected cache state and `:36` the exact scoped disconnect request. | PASS |
| MCP-07 | Structured setup/errors and no false connected badge, browser state/actor/workspace binding and one StrictMode completion. `src/hooks/useCanvaConnection.test.tsx:26` asserts stored browser state/actor/workspace; `:41` asserts the actual structured error and `:44` excludes unsafe redirect/storage. `src/pages/Auth/CanvaCallbackPage.test.tsx:17` requires one invocation, `:18` exact original workspace/code/state and `:24` rejects absent/wrong-state/wrong-user cases without a call. `:28`, `:32`, `:36`, `:42` cover cancellation, missing code, server failure and signed-out users. `supabase/functions/_shared/mcp/handler.test.ts:111` requires disconnected when credentials are removed; `src/components/automacoes/CanvaConnectionCard.test.tsx:36` excludes the false connected badge for stale cached status. | PASS |

All 15 numbered criteria have local evidence. No precision gap or unresolved functional defect was found in the reviewed scope. Tests assert resulting data and complete relevant request payloads, not merely call counts. Existing page/route tests gained cases and mocks; their prior assertions were not weakened or removed.

## Discrimination Sensor

Seven independent behavior mutations ran in detached worktree `canva-verifier-scratch`, based on `3b16aea`. The real source and tests were never mutated. Each scratch source was restored before the next mutation. Expanded depth was selected because OAuth and credential isolation are critical paths.

| Mutation | Target and altered behavior | Outcome |
| --- | --- | --- |
| 1 | `supabase/functions/_shared/mcp/handler.ts:40`: remove non-admin refusal | Killed: expected refusal became a failing handler outcome |
| 2 | `supabase/functions/_shared/mcp/handler.ts:54`: downgrade S256 to plain | Killed by exact PKCE-method assertion |
| 3 | `supabase/functions/_shared/mcp/handler.ts:62`: replace original verifier with another value | Killed by verifier-binding assertion |
| 4 | `supabase/functions/_shared/mcp/canva.ts:30`: disable SSE response handling | Killed by the SSE paginated-discovery result test |
| 5 | `src/pages/Auth/CanvaCallbackPage.tsx:14`: remove browser user binding | Killed by wrong-user callback test |
| 6 | `supabase/functions/_shared/mcp/handler.ts:70`: bypass lease acquisition/refusal | Killed by refresh exclusivity and lease identity tests |
| 7 | `supabase/migrations/20261203110533_mcp_canva_connections.sql:36`: remove actor/workspace state predicates | Killed by real PostgreSQL wrong-actor/workspace assertions |

**Sensor outcome**: 7 killed, 0 survived. sensor.json records exits and failing tests. The real tracked porcelain was empty both before and after the sensor. The scratch dependency junction was unlinked before removing the scratch worktree; no dependency target or real user file was removed. The isolated database harness recreated only its local scratch database.

## Gate Results

- Independent full app suite at final code revision: **561 passed, 0 failed, 0 skipped**, 55 files. Baseline was 519; this feature adds 42 cases.
- Independent production build: passed.
- Independent targeted ESLint: passed.
- Independent backend adapter typecheck using installed Supabase SDK declarations: passed.
- Author's complete native PostgreSQL run: **106 passed**; independent sensor baseline exercised the focused database cases, and the isolated ownership mutation was caught. Database baseline was 99; seven cases added.
- Frontend TypeScript comparison supplied by the author: baseline **50**, current **50**, zero introduced diagnostics. This is not a clean whole-project typecheck; unrelated pre-existing diagnostics remain.
- Code review: changes stay within automation/catalog/Canva authentication surfaces, match the existing React/Supabase split and preserve Frame.io. No write MCP tool is called. Deno runtime deployment itself was not boot-tested by this review; its adapter was typechecked and inspected.

## Activation and UAT Limits

PASS means the local implementation is reviewable and passes the checks above. It does not certify a connected Canva account or a production release. The current production server has no CANVA app credentials according to the author's name-only configuration check. Owner configuration in the Canva Developer Portal, production secrets, migration/function/frontend publication and live authorization are still required. No real user tokens, Canva design writes, provider billing or external messages were used for this verification. The browser preview uses explicit fake data. Human interactive UAT has not been performed.

The feature discovers connection capabilities; it does not yet expose Canva tools to the enterprise AI agent or execute design workflows. This limitation is explicit in the spec and activation document.

## Ranked Gaps

None blocking local acceptance. Publication and live owner authorization are activation steps, not evidence already obtained. No lesson was recorded: this verification produced no surviving mutant, uncovered criterion, precision gap or specification deviation.
