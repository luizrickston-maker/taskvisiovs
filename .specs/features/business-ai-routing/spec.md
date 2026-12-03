# Rotative business AI and daily pending repair

## Problem Statement

Production Telegram ignored agent routing fields and only loaded default agents; the user's new agent was not default. A request for daily pending work invented resource pendencias and filter data, producing Forbidden resource. The configured simple model o1-preview is shut down. User approved making operador taskvision default and replacing its simple model with gpt-4.1-nano, keeping standard gpt-4o-mini and complex gpt-5-mini.

## Out of Scope

- Automatically changing other users' agents or provider credentials.
- Price estimates presented as billed cost, token savings guarantees or an extra paid classifier call.
- Replaying failed production commands or sending Telegram test messages without user request.
- Publication before specific deployment authorization; all work is first verified locally.

## Assumptions & Open Questions

| Decision | Chosen default | Rationale | Confirmed? |
| --- | --- | --- | --- |
| Agent | operador taskvision as default for chat and Telegram | User explicitly accepted | y |
| Simple model | openai/gpt-4.1-nano | User accepted replacing shutdown o1-preview | y |
| Other levels | Preserve configured gpt-4o-mini and gpt-5-mini | User accepted exact configuration | y |
| Routing | Deterministic intent rules, not a paid classifier | No classifier token cost; traceable decisions | n |
| Daily scope | Corporate tasks/projects, unpublished editorial, unpaid bills due today/overdue; own agenda today; undated work counted separately | Concrete read-only enterprise summary | n |

Open questions: none. Live provider access and actual savings remain external verification, not local-test claims.

## User Stories

### P1: Route to the configured model

**Acceptance Criteria**:

1. WHEN routing is enabled THEN pure greetings/thanks SHALL select simple, operational reads/writes SHALL select standard, analysis/planning/multi-step requests SHALL select complex even when prefixed by a greeting; short referential follow-ups SHALL consider the preceding user request. (ROT-01)
2. WHEN a tier is selected THEN the server SHALL use its configured model and active key owned by the actor, falling back to the principal key only when no tier key is selected; explicit foreign/inactive keys, provider/model mismatches and known shutdown o1-preview SHALL fail clearly before provider calls. Disabled routing SHALL retain the main model. (ROT-02)
3. WHEN agent configuration is loaded THEN both channels SHALL resolve the same explicit agent or active default, and missing defaults SHALL remain visible as a system fallback rather than silently selecting an unrelated agent. (ROT-03)
4. WHEN a model is invoked THEN the run SHALL record actual provider/model/tier/reason and returned input/output token counts, including zero/unknown usage honestly; classify locally without a paid routing call and bound completion output by tier — 768 tokens for simple, 2048 for standard and 4096 for complex, never above the agent's own max_tokens. (ROT-04)

### P1: Read daily pending work safely

**Acceptance Criteria**:

1. WHEN the user asks daily pending work THEN the executor SHALL preload a read-only daily_pending tool result before generation, using the current America/Sao_Paulo date without accepting an invented resource or date filter. Other business requests SHALL receive the actual resource catalog with resource enum. (DAY-01)
2. WHEN daily_pending executes THEN its database operation SHALL apply authenticated RLS and selected workspace scope, include corporate task/project due dates <= today, unpublished editorial due dates in local time <= today, unpaid noncancelled bills <= today and only the actor's agenda today; completed/future/foreign/personal-project work SHALL be excluded. (DAY-02)
3. WHEN summary records exceed 100 THEN the result SHALL return earliest-due 100 with exact total, per-source totals and truncated=true, with undated tasks/projects counted separately; empty results SHALL state zero without invented items. (DAY-03)
4. WHEN summary calls repeat THEN the database SHALL reuse the audited result for the same run/call and refuse mismatched actor, revoked manager, inactive run or changed command; no business row SHALL be mutated. (DAY-04)
5. WHEN a tool fails THEN the runtime SHALL preserve failure visibility and stop unknown-outcome retries, never turn a failed mutation into a success claim. (DAY-05)

### P1: Visible configuration and evidence

**Acceptance Criteria**:

1. WHEN the manager opens recent executions THEN the UI SHALL display the recorded actual model, routing tier/reason and available token counts, and show legacy runs without invented model/usage. (OBS-01)
2. WHEN selecting models THEN the form SHALL offer GPT-4.1 nano and reject known shutdown o1-preview or incompatible direct-provider models before saving; it SHALL preserve the user's existing compatible tier selections and describe token routing as rules rather than guaranteed savings. (OBS-02)

## Requirement Traceability

| Requirement ID | Story | Phase | Status |
| --- | --- | --- | --- |
| ROT-01 | Intent routing | Execute | Verified |
| ROT-02 | Config selection | Execute | Verified |
| ROT-03 | Shared configuration | Execute | Verified |
| ROT-04 | Model evidence | Execute | Verified |
| DAY-01 | Pending tool | Execute | Verified |
| DAY-02 | Scoped summary | Execute | Verified |
| DAY-03 | Bounds and totals | Execute | Verified |
| DAY-04 | Audit and authorization | Execute | Verified |
| DAY-05 | Failure semantics | Execute | Verified |
| OBS-01 | Run model display | Execute | Verified |
| OBS-02 | Configuration validation | Execute | Verified |
