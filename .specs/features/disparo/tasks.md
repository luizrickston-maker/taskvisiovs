# Disparo Tasks

## Execution Protocol (MANDATORY -- do not skip)

Implement these tasks with the `tlc-spec-driven` skill: **activate it by name and follow its Execute flow and Critical Rules.** Do not search for skill files by filesystem path. The skill is the source of truth for the full flow (per-task cycle, sub-agent delegation, adequacy review, Verifier, discrimination sensor).

**If the skill cannot be activated, STOP and tell the user - do not proceed without it.**

---

**Design**: `.specs/features/disparo/design.md`
**Status**: Approved

---

## Test Coverage Matrix

> Generated from codebase, project guidelines, and spec - confirm before Execute. Guidelines found: **none** — the repo has no `AGENTS.md`, `CONTRIBUTING.md` or testing/quality doc, and no coverage threshold in `vitest.config`. Strong defaults applied.

Evidence for the commands: `package.json` scripts (`test` = `vitest run`, `test:db` = `vitest run --config tests/db/vitest.config.ts`, `build` = `vite build`, `lint` = `eslint .`), `vite.config.ts` `test.include = ["src/**/*.test.{ts,tsx}", "supabase/functions/**/*.test.{ts,tsx}"]`. The linter is **not** a gate: the recorded baseline is 202 pre-existing problems.

| Code Layer | Required Test Type | Coverage Expectation | Location Pattern | Run Command |
| ---------- | ------------------ | -------------------- | ---------------- | ----------- |
| Domain / pure logic (`_shared/blast/*`, `_shared/whatsapp/*`, `src/lib/disparo.ts`) | unit | All branches; 1:1 to spec ACs; every listed edge case | `supabase/functions/_shared/**/*.test.ts`, `src/lib/*.test.ts` | `npm run test` |
| Edge functions (`blast-dispatch`, `blast-start`, `blast-ai-preview`) | unit | Every row of design's Error Handling Strategy: happy path **and** each failure path | `supabase/functions/**/*.test.ts` | `npm run test` |
| React pages / components / hooks | unit | Every state named in an AC: loading, empty, validation error, success, denied | `src/**/*.test.tsx` | `npm run test` |
| Database: schema, RLS, CHECKs, unique index, view | integration | Every AC enforced in the DB: admin-only RLS, `UNIQUE(campaign_id, phone)`, window/limit CHECKs, view totals | `tests/db/*.test.ts` | `npm run test:db` |
| Route + sidebar wiring | unit | BLAST-08, BLAST-09 outcomes | `src/AppRoutes.test.tsx`, `src/components/layout/AppSidebar.test.tsx` | `npm run test` |
| Config (`config.toml`) / secrets | none | — build gate only, ending in `tests/check-bundle-secrets.mjs` | — | `node tests/check-bundle-secrets.mjs` |

## Gate Check Commands

| Gate Level | When to Use | Command |
| ---------- | ----------- | ------- |
| Quick | After unit-only tasks | `npm run test` |
| Full | After a task that touches the schema | `npm run test && npm run test:db` |
| Build | After phase completion | `npm run test && npm run test:db && npx tsc --noEmit && npm run build && node tests/check-bundle-secrets.mjs` |

---

## Execution Plan

Phases are ordered and run sequentially — each phase completes before the next begins, and tasks within a phase execute in order.

### Phase 1: Fundação (banco + transportador)

```
T1   T2
```

### Phase 2: Lógica pura do motor

```
T2 → T3 → T4 → T5
```

### Phase 3: Edge Functions

```
T5 → T6 → T7 → T8
```

### Phase 4: Frontend

```
T8 → T9 → T10 → T11 → T12
```

---

## Task Breakdown

### T1: Migration das tabelas, view, RLS e cron

**What**: Migration aditiva `blast_campaigns`, `blast_recipients`, `blast_send_attempts`, view `blast_daily_stats`, RLS admin-only, trigger `updated_at` e `trigger_blast_dispatch` com `pg_cron` a cada minuto.
**Where**: `supabase/migrations/20261204120000_disparo_blast.sql`
**Depends on**: None
**Reuses**: `supabase/migrations/20260626180000_agenda_reminders.sql` (cron + `net.http_post` + seed de `private.app_config`), `is_workspace_admin` (AD-006)
**Requirement**: BLAST-01, BLAST-02, BLAST-04, BLAST-06

**Tools**:

- MCP: NONE
- Skill: NONE

**Done when**:

- [x] Tabelas, CHECKs, `UNIQUE (campaign_id, phone)`, índice e view criadas
- [x] RLS: só `is_workspace_admin(...) OR is_super_admin(...)` lê e escreve
- [x] `cron.schedule('blast-dispatch', '* * * * *')` + comentário de seed de `blast_fn_url`
- [x] Gate `npm run test:db` passa com o teste novo

**Tests**: integration
**Gate**: full

---

### T2: Transportador de WhatsApp compartilhado

**What**: Extrair o envio agzap de `notify-appointment` para `_shared/whatsapp/send.ts` (`normalizeNumber`, `sendText` com timeout 10s) e fazer `notify-appointment` importá-lo sem mudança de comportamento.
**Where**: `supabase/functions/_shared/whatsapp/send.ts`
**Depends on**: None
**Reuses**: `supabase/functions/_shared/notify-appointment.ts:105-175`
**Requirement**: BLAST-02

**Tools**:

- MCP: NONE
- Skill: NONE

**Done when**:

- [x] `normalizeNumber` e `sendText` exportadas com os mesmos contratos de hoje
- [x] `notify-appointment` importa o adaptador e sua suíte existente continua verde
- [x] Testes novos cobrem sucesso, HTTP não-2xx, timeout e URL/token ausentes
- [x] Gate `npm run test` passa

**Tests**: unit
**Gate**: quick

---

### T3: Parse e validação da fila

**What**: `parseRecipients` (uma linha por número, normalização, dedupe, `invalid` com motivo) e `validateCampaign` (janela no mesmo dia com `start < end`, `daily_limit >= 1`, `interval_seconds` 10–3600, canal `agzap`, ao menos um `pending`).
**Where**: `supabase/functions/_shared/blast/queue.ts`
**Depends on**: T2
**Reuses**: `_shared/whatsapp/send.ts` (`normalizeNumber`)
**Requirement**: BLAST-01

**Tools**:

- MCP: NONE
- Skill: NONE

**Done when**:

- [x] Casos de spec cobertos: número inválido, duplicado, vazio, janela invertida, limite 0, intervalo fora da faixa
- [x] Gate `npm run test` passa

**Tests**: unit
**Gate**: quick

---

### T4: Planejamento do tick

**What**: `isWithinWindow`, `batchSizeFor` (`min(30, ceil(60/interval))`), `remainingQuota` e `planTick` combinando janela, `starts_at`, limite diário, `available_at` e o teto do tick.
**Where**: `supabase/functions/_shared/blast/scheduler.ts`
**Depends on**: T3
**Reuses**: tipos de `queue.ts`
**Requirement**: BLAST-02, BLAST-07

**Tools**:

- MCP: NONE
- Skill: NONE

**Done when**:

- [x] Fora da janela → nada planejado; dentro → teto respeitado
- [x] Limite diário zerado/atingido → nada planejado; `starts_at` futuro → nada planejado
- [x] Status `paused`/`completed`/`cancelled` → nada planejado
- [x] Gate `npm run test` passa

**Tests**: unit
**Gate**: quick

---

### T5: Personalização com fallback de IA

**What**: `personalize()` que reescreve a mensagem base via `completeProvider` e devolve `fallback: true` em falha, timeout, chave ausente ou texto vazio.
**Where**: `supabase/functions/_shared/blast/personalize.ts`
**Depends on**: T4
**Reuses**: `supabase/functions/_shared/business-ai/provider.ts`
**Requirement**: BLAST-03

**Tools**:

- MCP: NONE
- Skill: NONE

**Done when**:

- [x] Sucesso devolve o texto da IA com `fallback: false`
- [x] Falha do provedor / sem chave / texto vazio devolvem a base com `fallback: true`
- [x] Gate `npm run test` passa

**Tests**: unit
**Gate**: quick

---

### T6: Edge Function do motor

**What**: `blast-dispatch` autenticado por `x-notify-secret`: lê campanhas `running`, reclama a fila com `FOR UPDATE SKIP LOCKED`, personaliza, envia, grava status e tentativa, incrementa `available_at` e fecha campanha sem pendentes.
**Where**: `supabase/functions/blast-dispatch/index.ts`
**Depends on**: T5
**Reuses**: `process-agenda-reminders` (auth do cron), `sendText`, `planTick`, `personalize`
**Requirement**: BLAST-02, BLAST-03, BLAST-05

**Tools**:

- MCP: NONE
- Skill: NONE

**Done when**:

- [x] Secret errado → 401; sem campanhas → 200 sem envio
- [x] Janela/limite aplicados; sucesso grava `sent` + tentativa; falha grava `failed` + tentativa
- [x] IA com fallback grava `ai_fallback`
- [x] Último pendente concluído muda a campanha para `completed`
- [x] Gate `npm run test` passa

**Tests**: unit
**Gate**: quick

---

### T7: Edge Function de criação/início

**What**: `blast-start` com JWT + checagem de admin: cria a campanha, monta a fila com `parseRecipients`, valida com `validateCampaign` e muda para `running`.
**Where**: `supabase/functions/blast-start/index.ts`
**Depends on**: T6
**Reuses**: auth/cheque de `send-charge-now`, `parseRecipients`, `validateCampaign`
**Requirement**: BLAST-01

**Tools**:

- MCP: NONE
- Skill: NONE

**Done when**:

- [x] Não autenticado 401; não admin 403; validação 400 sem gravar
- [x] Suário válido cria campanha `running` com fila `pending` + `invalid`
- [x] Iniciar sem pendentes → 400 mantendo o status
- [x] Gate `npm run test` passa

**Tests**: unit
**Gate**: quick

---

### T8: Edge Function de pré-visualização de IA

**What**: `blast-ai-preview` devolvendo uma amostra da mensagem personalizada para o formulário.
**Where**: `supabase/functions/blast-ai-preview/index.ts`
**Depends on**: T7
**Reuses**: `personalize`, auth de `blast-start`
**Requirement**: BLAST-03

**Tools**:

- MCP: NONE
- Skill: NONE

**Done when**:

- [x] Devolve `{ message, fallback }` com a chave ativa do workspace
- [x] Sem chave ou falha devolve a base com `fallback: true`
- [x] Gate `npm run test` passa

**Tests**: unit
**Gate**: quick

---

### T9: Tipos, helpers e hook de dados

**What**: `src/lib/disparo.ts` (tipos, `parsePhoneList`, formatters) e `src/hooks/useDisparos.ts` (queries/mutations TanStack Query).
**Where**: `src/lib/disparo.ts`
**Depends on**: T8
**Reuses**: padrão de `src/lib/cobrancas.ts` e `src/hooks/useFrameioCreateStructure.ts`
**Requirement**: BLAST-01, BLAST-04

**Tools**:

- MCP: NONE
- Skill: NONE

**Done when**:

- [x] Tipos e formatters cobertos por teste unitário
- [x] Hook com `queryKey`, invalidação e tratamento de erro
- [x] Gate `npm run test` passa

**Tests**: unit
**Gate**: quick

---

### T10: Rota e item de menu

**What**: Rota `/pj/disparo` em `src/App.tsx`, item **Disparo** no `AppSidebar` (gating de admin, mesmo padrão do MENU-01) e no `MobileNav`.
**Where**: `src/components/layout/AppSidebar.tsx`
**Depends on**: T9
**Reuses**: padrão de `/pj/automacoes` (`src/App.tsx:302`, `AppSidebar.tsx:106-116`)
**Requirement**: BLAST-01

**Tools**:

- MCP: NONE
- Skill: NONE

**Done when**:

- [x] Admin vê o item apontando para `/pj/disparo`; não admin não vê
- [x] Rota renderiza a página e devolve 403 para não admin
- [x] `AppSidebar.test.tsx` e `AppRoutes.test.tsx` cobrem os dois casos
- [x] Gate `npm run test` passa

- [x] MobileNav: sem item, como Automações — o menu mobile só leva entradas não-admin

**Tests**: unit
**Gate**: quick

---

### T11: Formulário e lista de disparos

**What**: `DisparoForm` (canais, números, mensagem, alternador IA, limite, janela, intervalo, `starts_at`) e `DisparoList` (progresso, enviados hoje vs. limite).
**Where**: `src/components/disparo/DisparoForm.tsx`
**Depends on**: T10
**Reuses**: `src/components/automacoes/ClientStructureForm.tsx`, `Card`/`Button`/`Switch` de `src/components/ui`
**Requirement**: BLAST-01, BLAST-06

**Tools**:

- MCP: NONE
- Skill: NONE

**Done when**:

- [x] Canais: Agzap selecionável, Cloud API desabilitado "em breve"
- [x] Validação inline: janela, limite, intervalo, ao menos um número válido
- [x] Contagem de números válidos/inválidos em tempo real
- [x] Gate `npm run test` passa

**Tests**: unit
**Gate**: quick

---

### T12: Detalhe, métricas e página

**What**: `DisparoDetail` (fila filtrável, pausar/retomar/cancelar/reenviar falhas, tentativas), `DisparoMetrics` (enviados/falhas/inválidos/%, série diária com seletor dia/semana/mês) e `DisparoPage` costurando as quatro seções.
**Where**: `src/pages/PJ/DisparoPage.tsx`
**Depends on**: T11
**Reuses**: `src/components/ui/chart.tsx`
**Requirement**: BLAST-04, BLAST-05, BLAST-08

**Tools**:

- MCP: NONE
- Skill: NONE

**Done when**:

- [x] Ações de status validam transições e mostram o erro do servidor
- [x] Métricas fecham a conta (enviados + falhas + inválidos = total) e respeitam o fuso SP
- [x] Página coberta por teste com os quatro estados (lista vazia, em andamento, com falhas, métricas)
- [x] Gate `npm run test && npx tsc --noEmit` passa

**Tests**: unit
**Gate**: full

---

## Phase Execution Map

```
Phase 1 → Phase 2 → Phase 3 → Phase 4

Phase 1:  T1   T2
Phase 2:  T2 → T3 → T4 → T5
Phase 3:  T5 → T6 → T7 → T8
Phase 4:  T8 → T9 → T10 → T11 → T12
```

Execution is strictly sequential - there is no intra-phase parallelism.

---

## Task Granularity Check

| Task | Scope | Status |
| ---- | ----- | ------ |
| T1: Migration | 1 arquivo SQL + 1 teste | ✅ Granular |
| T2: Transportador | 1 módulo + refactor de 1 import | ✅ Granular |
| T3: Parse/validação | 1 módulo | ✅ Granular |
| T4: Planejamento do tick | 1 módulo | ✅ Granular |
| T5: Personalização | 1 módulo | ✅ Granular |
| T6: Motor | 1 endpoint | ✅ Granular |
| T7: Criação/início | 1 endpoint | ✅ Granular |
| T8: Pré-visualização | 1 endpoint | ✅ Granular |
| T9: Tipos + hook | 1 lib + 1 hook (coeso) | ✅ Granular |
| T10: Rota/menu | 1 página de wiring + testes | ✅ Granular |
| T11: Form + lista | 2 componentes coesos | ✅ Granular |
| T12: Detalhe + métricas + página | 3 arquivos de uma seção | ⚠️ Aceito: todos consomem o mesmo hook e só existem juntos na página |

---

## Diagram-Definition Cross-Check

| Task | Depends On (corpo) | Diagrama | Status |
| ---- | ------------------ | -------- | ------ |
| T1 | None | Phase 1 start | ✅ |
| T2 | None | `T1   T2` (sem seta) | ✅ |
| T3 | T2 | `T2 → T3 → T4 → T5` | ✅ |
| T4 | T3 | idem | ✅ |
| T5 | T4 | idem | ✅ |
| T6 | T5 | `T5 → T6 → T7 → T8` | ✅ |
| T7 | T6 | idem | ✅ |
| T8 | T7 | idem | ✅ |
| T9 | T8 | `T8 → T9 → T10 → T11 → T12` | ✅ |
| T10 | T9 | idem | ✅ |
| T11 | T10 | idem | ✅ |
| T12 | T11 | idem | ✅ |

Nenhuma dependência aponta para uma fase posterior.

---

## Test Co-location Validation

| Task | Code Layer | Matrix Requires | Task Says | Status |
| ---- | ---------- | --------------- | --------- | ------ |
| T1 | Database schema | integration | integration | ✅ |
| T2 | Domain / pure | unit | unit | ✅ |
| T3 | Domain / pure | unit | unit | ✅ |
| T4 | Domain / pure | unit | unit | ✅ |
| T5 | Domain / pure | unit | unit | ✅ |
| T6 | Edge function | unit | unit | ✅ |
| T7 | Edge function | unit | unit | ✅ |
| T8 | Edge function | unit | unit | ✅ |
| T9 | Domain + hook | unit | unit | ✅ |
| T10 | Route + sidebar | unit | unit | ✅ |
| T11 | React components | unit | unit | ✅ |
| T12 | React page | unit | unit | ✅ |
