# Automation Connections Hub Tasks

## Test Coverage Matrix

| Layer | Tests | Coverage | Location |
| --- | --- | --- | --- |
| UI | Vitest DOM and local browser | HUB-01..08, MCP-07 | src/components/automacoes and src/pages/Auth |
| Database | Real scratch PostgreSQL | MCP-02/04/05/06 | tests/db/mcp-connections.test.ts |
| Server | Injected HTTP and provider tests | MCP-01/02/03/05/06 | supabase/functions/_shared/mcp |

## Gate Check Commands

| Gate | Command |
| --- | --- |
| Quick | npm.cmd test -- mcp ConnectionsCatalog Canva AutomacoesPage |
| Full | npm.cmd run test:db -- mcp-connections |
| Build | npm.cmd test; npm.cmd run build; targeted ESLint; baseline typecheck comparison |

## Execution Plan

### Phase 1: Catalog

T1 -> T2

### Phase 2: Connection

T3 -> T4 -> T5 -> T6

### Phase 3: Acceptance

T7

## Task Breakdown

### T1: Connection catalog
**What**: Search, provider filters and initial Canva setup card.
**Where**: src/components/automacoes/ConnectionsCatalog.tsx
**Depends on**: None
**Tests**: ConnectionsCatalog behavior tests
**Gate**: Quick
**Done when**: HUB-02/03 and initial setup behavior pass.
**Status**: Complete in 5fc735a; four tests passed.

### T2: Workflow separation
**What**: Integrate catalog and retain Frame.io behavior in a separate section.
**Where**: src/pages/PJ/AutomacoesPage.tsx
**Depends on**: T1
**Tests**: Page, existing forms/hooks and local browser
**Gate**: Build
**Done when**: HUB-01/05/06/07/08 checks pass.
**Status**: Complete; 121 targeted tests, build, lint and desktop/mobile checks pass. spec.md records evidence.

### T3: Protected OAuth persistence
**What**: Service-only connection/state storage, atomic state consumption and refresh lease.
**Where**: supabase/migrations/20261203110533_mcp_canva_connections.sql
**Depends on**: T2
**Tests**: tests/db/mcp-connections.test.ts
**Gate**: Full
**Done when**: MCP-02/04/05/06 persisted-state outcomes pass.
**Status**: Complete. Seven real PostgreSQL tests passed. `tests/db/mcp-connections.test.ts` maps identity/expiry/replay refusal to MCP-02, credential persistence and role denial to MCP-04, exclusive lease/revision rejection to MCP-05 and scoped disconnect/resurrection refusal to MCP-06. Every test corresponds to these criteria; no existing tests changed. Runtime adapter must use these database fences.

### T4: Canva MCP transport
**What**: Fixed official endpoint, metadata validation, JSON/SSE initialization and paginated tools discovery.
**Where**: supabase/functions/_shared/mcp/canva.ts
**Depends on**: T3
**Tests**: canva.test.ts injected provider outcomes
**Gate**: Quick
**Done when**: MCP-03 transport and failure cases pass without tool execution.
**Status**: Complete. Six transport tests pass, covering JSON/SSE initialize-notify-list lifecycle, session headers, actual paginated tool outcomes, provider refusal, RPC identity/error validation, trusted metadata and token exchange/expiry. All assertions in canva.test.ts map to MCP-01/03/05; no write tool is invoked. Targeted lint passed. Official metadata endpoints were probed without authentication; no account credentials used.

### T5: Authorized OAuth endpoint
**What**: Start, complete, status, check and disconnect handler wired to authenticated actors and private storage.
**Where**: supabase/functions/mcp-connections
**Depends on**: T4
**Tests**: Shared handler tests and adapter typecheck
**Gate**: Quick
**Done when**: MCP-01/02/05/06 server behavior and adapter checks pass.
**Status**: Complete. Eleven handler tests plus six transport tests pass; targeted ESLint and backend adapter TypeScript check pass with installed Supabase SDK types. Tests assert actual PKCE challenge/state binding, no unauthenticated exchange, discovery-before-persistence, safe status payload, exclusive refresh/rotation persistence, concurrent/stale refusal, scoped disconnect and failure redaction. They map to MCP-01..07; no test outside this scope. The adapter uses real getUser/admin membership, state RPCs and revision/lease filters. No live user authorization or remote publication performed.

### T6: Canva connection UI
**What**: Real card, callback, connection hook and safe configuration states.
**Where**: src/components/automacoes/CanvaConnectionCard.tsx
**Depends on**: T5
**Tests**: Hook/card/callback DOM tests and route smoke
**Gate**: Build
**Done when**: MCP-07 lifecycle and real connection actions pass.
**Status**: Complete. Full regression: 559 app/domain tests and 106 scratch PostgreSQL tests pass; build and targeted lint pass. Frontend comparison against active main (9527ca4): 50 baseline diagnostics, 50 current, zero introduced. New UI assertions map connection actions/cache changes to MCP-05/06/07, StrictMode exactly-one callback invocation with original workspace to MCP-07, and state/user/cancellation/code/error refusal to MCP-02/07. Existing assertions are preserved; one unsupported test-library matcher was replaced by equivalent count plus payload assertions. Mobile preview remains 390px wide, with dialog bounds 16..374 and height 564px; filters preserve workflow forms. React checklist: derived state, unconditional hooks, scoped query keys, named controls/dialog, no secrets in fields, callback effect reuses a promise in StrictMode.

### T7: Activation documentation and independent acceptance
**What**: Record configuration requirements, complete verification and preserve project handoff.
**Where**: docs/automation-connections.md
**Depends on**: T6
**Tests**: Full regression, independent spec review and isolated discrimination sensor
**Gate**: Build
**Done when**: All local criteria verified; external activation and live acceptance gaps explicitly stated.
**Status**: Implementation and local gates complete. Activation documentation names the pending credentials and publication; 559 app/domain tests, 106 database tests, build and targeted lint pass. Baseline comparison introduces zero frontend diagnostics. Independent Verifier is the closing gate and runs next, with spec-anchored evidence and an isolated regression sensor. No production mutation was performed.

### Follow-up: Configuration removal

Root review found that a stored valid row could retain a connected label after server credentials were removed. Backend status and UI now both prioritize configured=false. Two added MCP-07 regressions assert disconnected/setup state and refusal of check calls. Focused gate required before commit; independent verifier notified.
