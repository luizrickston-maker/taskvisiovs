# STATE

## Decisions

### AD-001
- **Decision**: Workspace-scoped features get their own tables with a `workspace_id` column plus `has_workspace_access(workspace_id)` in RLS, rather than adding columns to the pre-workspace `public.time_blocks`.
- **Reason**: `time_blocks` predates the workspace model, has no `workspace_id`, and its RLS is still `auth.uid() = user_id`. It feeds `/caixa`, `/meu-dia`, the personal PJ agenda and the WhatsApp AI tools. Relaxing its policy to let a manager read a collaborator's rows would also let a collaborator read the manager's personal agenda.
- **Trade-off**: Duplicated calendar-shaped tables, and the existing `AgendaPJ` views must be extracted before they can be reused instead of rewritten.
- **Scope**: All future features that need calendar or per-collaborator data visible to a manager.
- **Date**: 2026-10-19
- **Status**: active

### AD-002
- **Decision**: Cross-user rules are enforced in PostgreSQL — `BEFORE INSERT`/`BEFORE UPDATE` triggers plus RLS are the authority; client-side checks exist only for immediate feedback.
- **Reason**: RLS cannot restrict columns, and a stale tab or a hand-rolled request bypasses any TypeScript-only guard. A single `BEFORE UPDATE` trigger can host both the state machine and the field-level rights that column GRANTs would otherwise have to express.
- **Trade-off**: Enforcement logic is written in two languages. Conflict detection avoids the split by living once in SQL and being called by both the client RPC and the trigger; the state machine has no such sharing and relies on tests keeping the client's UX in step.
- **Scope**: Every feature touching multi-user rows.
- **Date**: 2026-10-19
- **Status**: active

### AD-003
- **Decision**: Edge-function logic that must be unit-tested is written as pure TypeScript under `supabase/functions/_shared/` and imported from there by both the Deno function and the Vitest suite.
- **Reason**: Deno is not installed on the development machine, so edge functions cannot be executed locally. A dependency-free module gives one source of truth that Vitest can run without duplicating the logic on the client.
- **Trade-off**: Shared modules cannot use Deno-specific APIs, so any I/O has to stay in the function and out of the shared file.
- **Scope**: All Supabase Edge Functions in this repo.
- **Date**: 2026-10-19
- **Status**: active

### AD-004
- **Decision**: Vitest + `@testing-library/react` + `jsdom` is the project's test harness; no feature work starts before the harness exists and runs.
- **Reason**: The repo shipped with no test runner, no test files and no `test` script, while the development process requires a runner to decide when a task is complete. Vite and Vitest share a config pipeline, so this is the lowest-friction choice.
- **Trade-off**: Adds dev dependencies and a second config surface; jsdom cannot exercise real Postgres behaviour, so database-authoritative requirements need a separate strategy.
- **Scope**: The whole repository.
- **Date**: 2026-10-19
- **Status**: active

### AD-005
- **Decision**: Database tests run against a natively installed Windows PostgreSQL 17 with a Supabase-compatibility bootstrap, not against `supabase start` in Docker.
- **Reason**: This machine has no WSL and Docker Desktop is bound to the Linux engine, so its daemon cannot start; installing WSL needs a reboot the user has ruled out. The user asked for a free local database with no Linux emulation. The bootstrap supplies only Supabase's *auth plumbing* (`auth.uid()` reading `request.jwt.claims` exactly as Supabase does, `auth.users`, the `anon`/`authenticated`/`service_role` roles, the `supabase_realtime` publication, and no-op `net.http_post`/`cron.schedule`/`storage` stubs); everything actually under test — RLS, CHECKs, triggers, feature SQL — is unmodified PostgreSQL.
- **Trade-off**: Anything depending on Supabase's real auth server (token issuance, refresh rotation, JWT verification) is not covered here, and the stub set must be maintained if a migration introduces a new Supabase-specific object.
- **Scope**: All database testing in this repository.
- **Date**: 2026-10-19
- **Status**: active

### AD-006
- **Decision**: Where a table is shared between a manager and one or more collaborators, manager-side RLS uses `is_workspace_admin(workspace_id, auth.uid()) OR is_super_admin(auth.uid())` — never `has_workspace_access(workspace_id)` alone.
- **Reason**: `has_workspace_access` is true for any row in `workspace_members`, and `supabase/functions/create-collaborator/index.ts:139,189` inserts collaborators there with role `member`. Using it as the sole predicate would let collaborator A read collaborator B's rows, breaking the spec's absolute requirement that a collaborator sees only their own rows.
- **Trade-off**: Manager-side and collaborator-side access must be written as separate policies instead of one shared permissive predicate, so a shared-table policy set grows from 1 to 2 policies per operation.
- **Scope**: Any table carrying a `member_user_id` or otherwise holding per-collaborator rows inside a workspace.
- **Date**: 2026-10-19
- **Status**: active

### AD-007
- **Decision**: When a manager and a collaborator share write access to the same row, "accepting" and "withdrawing" are gated as distinct acts rather than treating a status column as wholly one party's.
- **Reason**: `MGR-09` and the user-confirmed assumption required the manager to cancel an appointment they created, while the spec also requires that only the collaborator may accept. The first design collapsed both into "manager may not touch `status`", which made the manager unable to withdraw their own scheduling. Separating the two — manager may set `cancelled`, never `confirmed` — satisfies both requirements, and `decided_by` becomes "whoever ended it" rather than "the collaborator".
- **Trade-off**: The state machine's allowed set is asymmetric and per-role, so a future change to the lifecycle must consider two actors rather than one, and the guard is more code than a blanket refusal.
- **Scope**: Any workflow where one party proposes and another party accepts, with a shared record.
- **Date**: 2026-10-19
- **Status**: active

### AD-008
- **Decision**: When a privileged user writes a row *on behalf of another person*, the INSERT `WITH CHECK` must constrain **who the row is about**, not only who is writing it — and where the validating table is not readable by the writer, the check runs as a `SECURITY DEFINER` function with an explicit `SET search_path`.
- **Reason**: `collaborator_appointments` originally had `WITH CHECK (is_workspace_admin(...) OR is_super_admin(...))`, which validates only the actor. That let a workspace admin write a row for **any** auth user, who would then see it in their own portal through a policy keyed on `auth.uid() = member_user_id`. An INVOKER guard was rejected because `corporate_team` is readable only by `user_id` or the member itself, so a second legitimate admin of the same workspace could not see a colleague's row and would have been refused — fail-closed in the wrong direction.
- **Trade-off**: `SECURITY DEFINER` widens what the function can read, so it needs `SET search_path` pinned and must be reachable only after `WITH CHECK` has already constrained the caller.
- **Scope**: Any table where one party creates records belonging to another.
- **Date**: 2026-10-19
- **Status**: active

### AD-009
- **Decision**: A table that stores a third-party credential is created with `ENABLE ROW LEVEL SECURITY` and **no policies at all** (only `service_role` can read it). The client learns its state through a `SECURITY DEFINER` function with an explicit `SET search_path` that returns only non-secret columns, gated on `is_workspace_admin(workspace_id, auth.uid())`. Edge functions read the credential itself exclusively from `Deno.env.get`.
- **Reason**: RLS cannot restrict columns, so any read policy on the base table puts the credential one careless `select('*')` away from the browser. `frameio_connections` is the first such table; the pattern exists partly already in `appointment_notification_log` (RLS on, no policies), which is the precedent AD-009 generalizes. It makes the spec's "secret never reaches client code" requirement structural rather than a convention someone can forget.
- **Trade-off**: Reading a non-secret fact (connected / reconnect required) costs an RPC round trip instead of a plain `select`, and every future credential table must remember to grant nothing to `authenticated`.
- **Scope**: Any table holding a third-party credential, API key or OAuth token.
- **Date**: 2026-11-18
- **Status**: active

## Handoff

- **Current feature**: `business-ai-reliability` — actionable failures, destructive work through the tool, and honest run status. Local implementation complete on 2026-12-04 (America/Sao_Paulo), branch `fix/business-ai-routing`, commits `5c97e6b..ce8a300`, **not pushed and not published**. Two lots ran in parallel on disjoint files: a UUID guard in the executor covering the resource, workflow and integration paths, plus prompt rules and a shared `runFailed` status helper.
- **Local verification**: 625 app/domain tests and 132 database tests pass; build, targeted ESLint, `validate_spec`, `validate_tasks` and `validate_state` all exit 0; typecheck baseline 50 / 50 / zero introduced.
- **Independent verification**: PASS in `.specs/features/business-ai-reliability/validation.md` — 5 of 8 criteria verified locally with `file:line` evidence, six behaviour mutations killed across three rounds, three flagged live-only. Two rounds failed on gaps in the author's own work: a guard that missed the workflow and integration casts, then a shared handler that mislabelled integer and numeric columns as missing UUIDs. Both were closed by probe against a database rebuilt from all 133 migrations, not by reading the commit.
- **Live-only**: REL-03, REL-04 and REL-05 stay `Implementing`. The prompt rules are present and asserted, but `toContain` proves the text exists, not that a model obeys it — production runs `48b08511 … 0abd500a` ignored a weaker version of the same rule. They close on a real Telegram request.
- **Known limitations**: a date/time cast still surfaces PostgreSQL's own message (`22007`), outside REL-01's uuid scope; scalar workflow `data` returns a caught `22023` rather than a friendly refusal.
- **Previous feature (published)**: `business-ai-secretary` — execution quality for the Telegram secretary. **Published to production on 2026-12-03 (America/Sao_Paulo)**, branch `fix/business-ai-routing` (it carries every release below), commits `43659ee..63ad4c5`, fast-forwarded into `main` after explicit user confirmation. Three lots ran in parallel on disjoint files: a verified field map plus an equality-filter rule in the prompt, a filter error that names valid fields, a read-only `caixa_summary` operation preloaded on cash intent, and conversation history deepened from six runs to twelve at the same 72,000-character ceiling.
- **Local verification**: 612 app/domain tests and 122 database tests pass; build, targeted ESLint, `validate_spec`, `validate_tasks` and `validate_state` all exit 0; typecheck baseline 50 / 50 / zero introduced.
- **Independent verification**: PASS in `.specs/features/business-ai-secretary/validation.md` — 8/8 criteria with `file:line` evidence, six behaviour mutations killed across three rounds, zero spec-precision gaps. Round 2 failed on two gaps in the author's own SEC-04 wording (verbs named but not implemented; a third condition enforced but unstated); both were closed and re-derived by a 71-input sweep with 0 divergences.
- **Production status**: migration `20261204000000_business_ai_secretary.sql` applied to `gvjvwirlgzrmmeekpyzh` (it was the only pending migration); function `business-ai` redeployed with eight source assets including the new `history.ts`. Readback confirms `business_ai_caixa_summary`, `business_ai_command`, `business_ai_runs.model_trace`, exactly one active default agent for the Telegram actor, and 41 `pj_caixa_transacoes` rows for the summary to report. Function answers HTTP 401 to an unauthenticated call. Nothing under `src/` changed, so no Vercel deploy was required; `main` and the branch both sit at `63ad4c5`.
- **Known limitation**: `business-ai/index.ts` `.limit(12)` is unasserted — that file is the Deno entry point, was equally untested before this feature, and asserting a constant would not stop an edit back to 6.
- **Not yet verified live**: no real Telegram command and no real provider call has been sent for this feature, so the filter rule, the cash preload and the deeper history still need one real request. No billing or savings figure is claimed.
- **Earlier feature (published)**: `business-ai-routing` — rotative model routing and daily-pending repair. **Published to production on 2026-12-03 (America/Sao_Paulo)** at commit `f9278bc`, merged to `main` by fast-forward from `fix/business-ai-routing` after explicit user confirmation. Deterministic tier intent rules select simple/standard/complex, both channels resolve one agent and key, `model_trace` records actual model/tier/reason/tokens, and a read-only `daily_pending` tool summary runs under workspace RLS.
- **Local verification**: 598 app/domain tests and 112 PostgreSQL tests pass; build, targeted ESLint, `validate_spec`, `validate_tasks` and `validate_state` all exit 0. Typecheck baseline comparison against the main checkout: 50 / 50 / zero introduced.
- **Independent verification**: PASS in `.specs/features/business-ai-routing/validation.md` — 11/11 criteria with `file:line` evidence, three fix→re-verify rounds, nine behavior mutations all killed, no spec-precision gap remaining. The review closed two ROT-01 intent gaps, missing `reason`/OBS-02/shape-guard/`max_tokens` assertions, pinned the per-tier budgets in the spec, and caught an `AiAgentForm.tsx` annotation that broke the typecheck baseline.
- **Production status**: migration `20261203133929_business_ai_routing_and_daily_pending.sql` applied to `gvjvwirlgzrmmeekpyzh` (it was the only pending migration). Readback confirms `business_ai_runs.model_trace`, `business_ai_daily_pending`, `business_ai_delegate` and `business_ai_catalog` all present, and exactly one active default agent for the Telegram actor `0127a209-34af-4a06-af61-98283056ec97`. Agent `operador taskvision` (`c5b733c8-3846-4865-a593-02141d1392ac`) set `is_default=true` and `model_name_simple='openai/gpt-4.1-nano'`, preserving `openai/gpt-4o-mini`, `openai/gpt-5-mini`, `routing_enabled=true`, the system prompt and the active OpenAI key `19e69b79-7a5e-4064-b5e6-efe9d334145a`. Function `business-ai` redeployed with all seven source assets. Vercel reports `Deployment has completed` on `f9278bc`; site HTTP 200, function HTTP 401 to an unauthenticated call.
- **Not yet verified live**: no real Telegram command and no real provider call has been sent since publication, so the selected tiers, `gpt-4.1-nano` availability and answer quality still need one real request. The earlier diagnosis stands as the reason the channel misbehaved: the actor had **no** default agent at all, so the executor fell back to a system model with no system prompt and invented resources (`Forbidden resource` on run `6f0be12d-9280-458f-b970-e83318bbb4fa`).
- **Scope limits**: the verification evidence is local (database suite on local scratch PostgreSQL). No billing or token-savings figure is claimed; token counts are per call only.
- **Pending action**: none for this feature — publication is complete. The only open item in the handoff is Canva activation (`CANVA_MCP_CLIENT_ID` / `CANVA_MCP_CLIENT_SECRET`).
- **Previous feature**: `automation-connections-hub`, local implementation complete on 2026-12-03 (America/Sao_Paulo), branch `feat/automation-connections-hub`, integrated by fast-forward into active main. UI catalog/search/type filters, Canva first via real per-user MCP OAuth, native Frame.io workflows preserved.
- **Local verification**: final 561 app/domain tests and 106 PostgreSQL tests pass; build, targeted lint and backend adapter typecheck pass. Frontend baseline comparison: 50 / 50 diagnostics, zero introduced.
- **Independent verification**: PASS in `.specs/features/automation-connections-hub/validation.md`, 15 criteria supported, seven isolated behavior mutations detected; no additional functional defects. Root configuration-removal edge case fixed and independently verified.
- **Production status**: published on 2026-12-03 after the user's explicit instruction. Migration `20261203110533_mcp_canva_connections.sql` and function `mcp-connections` deployed to `gvjvwirlgzrmmeekpyzh`; frontend code `42d10f1` succeeded in Vercel Production, deployment `6XvqhtbHLM236V14s4bqjawHThR9`. Public automation/callback assets and HTTP 200 confirmed; unauthenticated API returns 401. Database readback confirms two RLS tables, no anon/authenticated credential access, and service-only completion RPC. `CANVA_MCP_REDIRECT_URI` configured as `https://taskvisiovs.vercel.app/auth/canva/callback`.
- **Canva activation pending**: `CANVA_MCP_CLIENT_ID` and `CANVA_MCP_CLIENT_SECRET` are absent according to name-only configuration readback. Owner must enable MCP in Canva Developer Portal, register the callback above, configure those two credentials in Supabase Secrets and authorize their account. Never ask for secret values in chat. See `docs/automation-connections.md`.
- **Scope limits**: this release connects, refreshes, lists tools and disconnects Canva. It does not invoke Canva tools or add them to the enterprise AI agent. Live account authorization and human UAT remain unperformed until configuration/publication.
- **Preview**: `http://127.0.0.1:8082/?setup` (pending configuration), `http://127.0.0.1:8082/` (connect action), `http://127.0.0.1:8082/?connected` (connected demo). Isolated mock data, no live operations. Desktop and mobile 390px inspected; browser predicate detects horizontal overflow.
- **Previous business AI release**: published after user authorization on 2026-12-02, runtime `13b739c`, documentation `9527ca4`; two migrations and nine functions active. Auth probes 401; public agents chunk confirmed. Telegram is connected and working in production with @taskvisiovsbot (user-confirmed 2026-12-03). See `docs/business-ai-autonomy.md`; its external flow limitations remain unchanged.
- **Existing user files**: leave `.agents/`, `.claude/`, `.cursor/`, `.windsurf/` and `tests/db/scheduling-e2e-day28.test.ts` untouched in the original checkout.

### Previous Release Context

- **Feature**: `collaborator-agenda` — **SHIPPED** 2026-10-21 (migrations pushed, edge function deployed, `AGZAP_URL` set, `git push` `1716a95..a654bea`, Vercel reported `success` on `a654bea`). A live-bundle check confirmed `path:"/colaborador/agenda"` and chunk `ColaboratorAgendaPage-cy4aS0Vy.js` in production. **Cancellation round closed 2026-10-25** (`3edf8ce..bc7db2e`): COLAB-13, COLAB-14, MGR-13 and ACK-02…ACK-05 implemented and marked Verified.
- **Phase / Task**: cancellation scope **SHIPPED 2026-10-25** — `supabase functions deploy notify-appointment` first, then `git push` (`f397c76..07a37ae`, 14 commits); Vercel reported `success` on `07a37ae`. Three fix→re-verify iterations; round 3 PASS (13/13 ACs, 16 mutations all killed, `validate_state` exit 0). Gates as verified by hand: `npm run test` **246 passed** · `npm run test:db` **63 passed** · `npx tsc --noEmit` exit 0. Spec now **67 ACs**, 0 errors. No migration was added in the whole round.
- **Feature `automations` — DEPLOYED to production 2026-11-18.** All four steps complete: (1) `supabase db push` applied `20261118120000_automations_frameio.sql`; (2) `frameio-connect` (v2) and `frameio-create-structure` (v1) ACTIVE with `verify_jwt: true`; (3) `supabase secrets set --project-ref gvjvwirlgzrmmeekpyzh` set `FRAMEIO_CLIENT_ID`, `FRAMEIO_CLIENT_SECRET`, `FRAMEIO_REDIRECT_URI`; (4) `git push` `6e3335e..2c85960` and Vercel deployed commit `2c85960` — `state READY / readyState READY / readySubstate PROMOTED`, `source: git`, inspector `https://vercel.com/taskvision-s-projects/taskvisiovs/655mb3LZ3YZwzhJhEhhVWSyqCFCj`.
- **PENDING (security — user's action)**: (a) **rotate the Adobe Client Secret** — the value in Supabase is still the one pasted into the chat transcript; the user chose to rotate afterwards. (b) **rotate the Vercel token** `vcp_…` — also pasted into this transcript. Both are live credentials sitting in conversation history.
- **Note on the git fix**: `gh` already held both GitHub accounts; `LuizRickston` was the active one, which caused `403 denied to LuizRickston`. Fixed with `gh auth switch --user luizrickston-maker` plus `gh auth setup-git` (adds gh as a git credential helper in the global gitconfig). Revert with `gh auth switch --user LuizRickston` / `gh auth setup-git --unset`.
- **Uncommitted files**: none except the untracked `.agents/`, `.claude/`, `.cursor/`, `.windsurf/` skill-install directories, deliberately never staged.
- **Branch**: `main`, **20 commits ahead of `origin/main`** (HEAD `f6c2e76`), not pushed — a `git push` needs its own go-ahead.

