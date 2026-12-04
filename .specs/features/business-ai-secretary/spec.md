# Business AI secretary execution

## Problem Statement

Production Telegram can reach almost every resource in the app, but execution is unreliable in practice. On run `7b8f7970` the model tried `list time_blocks` with `filters {description, start_time}` — `description` is not a column and `start_time` is a `text` time, so the database answered `Unknown filter field` with no hint about valid fields. The model then fell back to an unfiltered `list limit 50`, returning fifty rows from July, and the run failed without cancelling anything. The model does not know table shapes, so it guesses, fails and dumps.

Separately there is no cash summary operation: `daily_pending` covers tasks, projects, editorial, bills and agenda but not `pj_caixa_transacoes`, so "como esta o caixa hoje" forces the model to page rows and add them up itself. Conversation history is capped at the six most recent runs, so context from earlier requests is lost.

## Out of Scope

- Changing how a run is marked failed when an intermediate action fails; the current wording exists so a partially applied run is not reported as clean.
- Partial or fuzzy matching on `filters`, which stays equality only.
- Any change to routing tiers, models or the agent configuration already published in `business-ai-routing`.
- Live provider calls or Telegram messages during verification.

## Assumptions & Open Questions

| Decision | Chosen default | Rationale | Confirmed? |
| --- | --- | --- | --- |
| Schema disclosure | Compact resource-to-field map in the system prompt | Removes a round trip and the guess-fail-dump cycle without a paid classifier | y |
| Filter guidance | Rule telling the model to build equality filters from the day, time and name the user already gave | Exactly the fields `filters` supports | y |
| Filter error | Database names the valid filterable fields | A wrong guess costs one round instead of a full dump | y |
| Cash summary | New read-only `caixa_summary` operation with an optional date or range | Mirrors the `daily_pending` discipline already proven | y |
| History depth | Twelve runs at 3000 characters per side | Same 72k character ceiling as today's six at 6000, twice the depth | y |

Open questions: none. Cost of the extra history is bounded by the same ceiling already in production.

## User Stories

### P1: Execute from what the user already said

**Acceptance Criteria**:

1. WHEN a request names a day, a time or a record name THEN the system prompt SHALL carry the real field names of the core resources so the model can build an equality `filters` object without a `describe` round trip, and SHALL instruct it to filter on those fields rather than listing without a filter. (SEC-01)
2. WHEN the model filters on a field that does not exist THEN the database SHALL reject it with a message naming the filterable fields of that resource, so the model can correct itself in one round. (SEC-02)
3. WHEN the user asks about the cash position THEN the executor SHALL offer a read-only `caixa_summary` operation returning exact entry, exit and balance totals for the workspace, scoped by the run's workspace and never mutating a row. (SEC-03)
4. WHEN the input carries a cash-domain token (`caixa`, `saldo`, `movimentacao`, `extrato`), carries no mutation verb (`criar`, `crie`, `excluir`, `exclua`, `apagar`, `apague`, `pagar`, `pague`, `transferir`, `transfira`, `atualizar`, `atualize`, `adicionar`, `adicione`, `registrar`, `registre`, `cancelar`, `cancele`, `marcar`, `marque`, `concluir`, `conclua`, `lanca`, `lancar`) **and** carries a current-position token (`como`, `qual`, `quanto`, `resumo`, `fechamento`, `o que`, `esta`, `hoje`, `saldo`, `extrato`, `mostra`, `mostre`, `veja`, `fecha`, `situacao`, `posicao`) THEN `caixa_summary` SHALL be preloaded as an initial tool result, the same way `daily_pending` is, so the answer needs no discovery round. The third condition exists because the preload defaults to today: `como esta o caixa hoje`, `qual o meu saldo`, `me mostra o caixa`, `fecha o caixa` and bare `saldo` qualify, while `pague a conta do caixa`, `excluir o caixa de hoje`, `transferir saldo para o caixa hoje`, bare `caixa` and `movimentacao de ontem` must not, since preloading today's position for a different period would hand the model the wrong numbers. (SEC-04)
5. WHEN `caixa_summary` receives a payload other than an empty object, a `date`, or a `from` and `to` pair THEN it SHALL refuse with a clear message instead of guessing. (SEC-05)

### P1: Keep context across requests

**Acceptance Criteria**:

6. WHEN a request needs earlier context THEN the executor SHALL load the twelve most recent completed runs in chronological order, each side capped at 3000 characters, with the total bounded so history can never exceed the ceiling already in production. (SEC-06)
7. WHEN history is built THEN the result SHALL keep user and assistant turns paired per run, oldest first, and SHALL never invent a turn for a run that has no response. (SEC-07)

### P1: Do not regress what works

**Acceptance Criteria**:

8. WHEN any of the above changes land THEN existing routing, daily-pending, tool-loop and configuration behaviour SHALL keep passing with no assertion weakened or removed. (SEC-08)

## Requirement Traceability

| Requirement ID | Story | Phase | Status |
| --- | --- | --- | --- |
| SEC-01 | Execute from what the user already said | Execute | Verified |
| SEC-02 | Execute from what the user already said | Execute | Verified |
| SEC-03 | Execute from what the user already said | Execute | Verified |
| SEC-04 | Execute from what the user already said | Execute | Verified |
| SEC-05 | Execute from what the user already said | Execute | Verified |
| SEC-06 | Keep context across requests | Execute | Verified |
| SEC-07 | Keep context across requests | Execute | Verified |
| SEC-08 | Do not regress what works | Execute | Verified |
