# Disparo Design

**Spec**: `.specs/features/disparo/spec.md`
**Status**: Approved

---

## Architecture Overview

O disparo é uma **fila dirigida por cron**: o usuário monta a campanha pela tela, uma Edge Function monta a fila e a coloca em `running`; a cada minuto o `pg_cron` chama `blast-dispatch`, que aplica janela, limite diário e intervalo, personaliza (ou não) a mensagem e envia pela agzap, registrando sucesso/falha por destinatário. Toda a regra de decisão é TypeScript puro em `supabase/functions/_shared/blast/` (AD-003), testada pelo Vitest sem Deno e sem rede.

```mermaid
graph TD
    A[DisparoPage /pj/disparo] -->|criar + colar números| B[blast-start]
    B --> C[(blast_campaigns)]
    B --> D[(blast_recipients)]
    A -->|pré-visualizar IA| E[blast-ai-preview]
    F[pg_cron a cada 1 min] -->|x-notify-secret| G[blast-dispatch]
    G --> H[shared/blast/scheduler.ts]
    H -->|janela, limite, intervalo| D
    H -->|use_ai| I[shared/blast/personalize.ts]
    I -->|completeProvider| J[ai_api_keys / provedor LLM]
    H --> K[shared/whatsapp/send.ts - agzap]
    K --> L[app.agzap.com.br]
    G --> M[status sent/failed + tentativas]
    M --> N[(blast_send_attempts)]
    O[Vista blast_daily_stats] --> P[Painel de métricas]
    N --> O
    M --> O
```

**Canal**: `channel` é gravado em `blast_campaigns` com `CHECK IN ('agzap','whatsapp_cloud')`. Hoje só `agzap` passa pelo validador; a UI mostra os dois com o oficial desabilitado. A troca de transportadora é uma troca de arquivo em `_shared/whatsapp/send.ts`.

---

## Code Reuse Analysis

### Existing Components to Leverage

| Component | Location | How to Use |
| --------- | -------- | ---------- |
| Envio agzap com timeout 10s e status `sent/failed/timeout/no_whatsapp` | `supabase/functions/_shared/notify-appointment.ts:105-175` | Extrair `sendToNumber`/`normalizeNumber` para `_shared/whatsapp/send.ts`; `notify-appointment` passa a importar — sem mudança de comportamento |
| Padrão cron → Edge Function com segredo | `supabase/migrations/20260626180000_agenda_reminders.sql` | Copiar `trigger_*` + `cron.schedule` + seed em `private.app_config` |
| Auth de Edge Function por JWT + checagem de workspace | `supabase/functions/send-charge-now/index.ts:48-70` | Modelo do `blast-start` |
| LLM genérico (openai/anthropic/google/openrouter) | `supabase/functions/_shared/business-ai/provider.ts` (`buildProviderRequest`, `completeProvider`, `conversationalOnly`) | Personalização por destinatário |
| Chaves de IA ativas do workspace | `src/hooks/useAiApiKeys.ts` / tabela `ai_api_keys` | Consulta server-side no dispatch |
| Módulo-modelo com gating de admin | `src/App.tsx:302`, `src/components/layout/AppSidebar.tsx:106-116`, `src/pages/PJ/AutomacoesPage.tsx` | Rota + item de menu + página |
| Hook de dados | `src/hooks/useFrameioCreateStructure.ts`, `src/hooks/useBriefings.ts` | TanStack Query com `queryKey` + `invalidateQueries` + toast |
| Formatação/dominio | `src/lib/cobrancas.ts` | Forma de `src/lib/disparo.ts` (tipos + normalização + formatters) |
| Gráfico | `src/components/ui/chart.tsx` | Painel de métricas |
| Guardas | `is_workspace_admin` (AD-006) | RLS de todas as tabelas novas |

### Integration Points

| System | Integration Method |
| ------ | ------------------ |
| agzap | `POST AGZAP_URL {token, number, type:'text', message}` (segredos `AGZAP_URL`/`AGZAP_TOKEN`) |
| pg_cron / pg_net | `cron.schedule('blast-dispatch', '* * * * *')` → `net.http_post` com `x-notify-secret` |
| Supabase | Tabelas novas com RLS, view de métricas, Edge Functions |
| IA | `ai_api_keys` ativa do workspace → `completeProvider` |

---

## Components

### `supabase/functions/_shared/whatsapp/send.ts`

- **Purpose**: transportador de WhatsApp atrás de uma única assinatura (aí entra o oficial depois).
- **Interfaces**:
  - `normalizeNumber(raw: string | null): string | null` — dígitos + `55` para 10/11 dígitos.
  - `sendText(number, message, deps): Promise<SendOutcome>` — `deps.env`, `deps.fetchImpl`, timeout 10s; retorna `sent | failed | timeout`.
- **Reuses**: lógica extraída de `notify-appointment.ts` (sem alteração de comportamento).

### `supabase/functions/_shared/blast/queue.ts`

- **Purpose**: parse e validação dos números colados e das regras do disparo (puro).
- **Interfaces**:
  - `parseRecipients(raw: string): { phone: string; error?: string }[]` — uma linha por número, dedupe por telefone, `invalid` com motivo.
  - `validateCampaign(input): { ok: true } | { ok: false; error: string }` — janela (`start < end`, mesmo dia), `daily_limit >= 1`, `interval_seconds` 10–3600, canal `agzap`, ao menos um `pending`.

### `supabase/functions/_shared/blast/scheduler.ts`

- **Purpose**: decide o que sair em cada tick (puro, sem I/O).
- **Interfaces**:
  - `isWithinWindow(nowSP, windowStart, windowEnd): boolean`
  - `batchSizeFor(intervalSeconds): number` — `min(30, ceil(60 / intervalSeconds))`
  - `remainingQuota(sentToday, dailyLimit): number`
  - `planTick(campaign, recipients, now): { send: Recipient[]; reason?: 'window' | 'limit' | 'idle' }` — combina janela, `starts_at`, limite, `available_at <= now` e o teto do tick.

### `supabase/functions/_shared/blast/personalize.ts`

- **Purpose**: reescreve a mensagem base por destinatário com fallback.
- **Interfaces**:
  - `personalize({ base, instructions, recipient }, deps): Promise<{ text: string; fallback: boolean }>` — usa `completeProvider`; qualquer falha, texto vazio ou ausência de chave devolve `base` com `fallback: true`.

### `supabase/functions/blast-dispatch/index.ts`

- **Purpose**: motor do cron — lê campanhas `running`, planeja o tick, envia e grava.
- **Reuses**: `x-notify-secret` (igual a `process-agenda-reminders`), `sendText`, `planTick`, `personalize`.
- **Claim de concorrência**: seleção em transação com `FOR UPDATE SKIP LOCKED` (BLAST-02/04).

### `supabase/functions/blast-start/index.ts`

- **Purpose**: cria a campanha + fila a partir do formulário, valida e põe `running`.
- **Reuses**: auth/cheque de workspace de `send-charge-now`, `parseRecipients`, `validateCampaign`.

### `supabase/functions/blast-ai-preview/index.ts`

- **Purpose**: devolve uma amostra da mensagem personalizada para o formulário.

### `src/pages/PJ/DisparoPage.tsx`

- **Purpose**: página única com as seções Lista / Novo / Detalhe / Métricas.
- **Depends on**: `src/hooks/useDisparos.ts`, `src/components/disparo/*`.

### `src/components/disparo/`

- `DisparoList.tsx` — campanhas com progresso e enviados hoje vs. limite.
- `DisparoForm.tsx` — nome, canais (Agzap / Cloud API desabilitado), números, mensagem, alternador IA + instruções, limite diário, janela, intervalo, `starts_at`.
- `DisparoDetail.tsx` — fila filtrável, pausar/retomar/cancelar/reenviar falhas, tentativas.
- `DisparoMetrics.tsx` — cards de sucesso/falha + série diária com seletor dia/semana/mês.

### `src/hooks/useDisparos.ts`

- **Purpose**: query/mutations TanStack Query (`['disparos', workspaceId]`), estilo `useFrameioCreateStructure.ts`.

### `src/lib/disparo.ts`

- **Purpose**: tipos (`BlastCampaign`, `BlastRecipient`, …), `parsePhoneList` no cliente para contagem em tempo real, formatters (`pt-BR` de data/hora, `%`).

---

## Data Models

### `public.blast_campaigns`

| Column | Type | Notes |
| ------ | ---- | ----- |
| id | uuid PK | `gen_random_uuid()` |
| workspace_id | uuid NOT NULL | FK `workspaces`, RLS |
| created_by | uuid | `auth.uid()` |
| name | text NOT NULL | |
| channel | text NOT NULL | `CHECK IN ('agzap','whatsapp_cloud')` |
| message_base | text NOT NULL | |
| use_ai | boolean NOT NULL DEFAULT false | |
| ai_instructions | text | |
| daily_limit | int NOT NULL | `CHECK >= 1` |
| window_start / window_end | time NOT NULL | default `08:00` / `18:00`; `CHECK window_start < window_end` |
| interval_seconds | int NOT NULL | `CHECK BETWEEN 10 AND 3600` |
| status | text NOT NULL DEFAULT 'draft' | `CHECK IN ('draft','running','paused','completed','cancelled')` |
| starts_at | timestamptz | opcional |
| created_at / updated_at | timestamptz | trigger `updated_at` |

### `public.blast_recipients` — a fila

| Column | Type | Notes |
| ------ | ---- | ----- |
| id | uuid PK | |
| campaign_id | uuid NOT NULL | FK, `ON DELETE CASCADE` |
| workspace_id | uuid NOT NULL | denormalizado para RLS |
| phone | text NOT NULL | normalizado, `UNIQUE (campaign_id, phone)` |
| name | text | vazio na v1 (números colados) |
| status | text NOT NULL | `CHECK IN ('pending','sent','failed','invalid','skipped')` |
| message_final | text | preenchido no envio |
| error | text | motivo da falha/inválido |
| ai_fallback | boolean NOT NULL DEFAULT false | |
| available_at | timestamptz NOT NULL DEFAULT now() | base do intervalo |
| sent_at | timestamptz | |
| created_at | timestamptz | |

Índice: `(campaign_id, status, available_at)`.

### `public.blast_send_attempts`

`id`, `recipient_id` FK, `campaign_id`, `status` (`sent|failed|timeout`), `detail`, `created_at`.

### `public.blast_daily_stats` (view)

`(workspace_id, campaign_id, day date, sent int, failed int, invalid int)` — `day` em `America/Sao_Paulo` (`(sent_at AT TIME ZONE 'America/Sao_Paulo')::date`), agregado por tentativa final de cada destinatário.

### Relationships

`workspace 1—N campaign 1—N recipient 1—N attempt`.

---

## Error Handling Strategy

| Error Scenario | Handling | User Impact |
| -------------- | -------- | ----------- |
| Janela/limite/intervalo inválidos | `blast-start` responde 400 antes de gravar | Erro no formulário, nada criado |
| Número sem DDD / não numérico | linha vira `invalid` com o motivo | Visto na fila; não bloqueia os outros |
| agzap fora do ar / timeout 10s | `failed` + tentativa com detalhe | Falha visível; botão reenviar |
| `AGZAP_URL`/`AGZAP_TOKEN` ausentes | `failed` com `AGZAP_URL/AGZAP_TOKEN não configurados` | Motor segue rodando, erros aparecem na fila |
| IA falha / sem chave / texto vazio | envia a base com `ai_fallback` | Mensagem sai, marcada como não personalizada |
| Execução do motor sem campanhas | sai com 200 e nada a enviar | Nenhum efeito |
| `x-notify-secret` errado | 401 | Cron não consegue disparar |
| Usuário não admin | 403 em criar/iniciar; menu sem o item | Sem acesso |
| Transição inválida (retomar `cancelled`) | 400 | Mensagem, nada muda |
| Tick concorrente | `FOR UPDATE SKIP LOCKED` | Nenhum destinatário recebe duas vezes |
| Motor caiu após enviar e antes de gravar | reexecução reenvia o mesmo destinatário (at-least-once) | Risco aceito e documentado; tentativas registram o histórico |

---

## Risks & Concerns

| Concern | Location | Impact | Mitigation |
| ------- | -------- | ------ | ---------- |
| `notify-appointment` tem `sendToNumber` privado e testes próprios | `supabase/functions/_shared/notify-appointment.ts:105` | Extrair para o adaptador comum pode quebrar o comportamento notificado | Extração comportamental idêntica + suíte existente de `notify-appointment` deve continuar verde na mesma tarefa |
| Envio é *at-least-once* se a função cair entre o envio e o commit | `blast-dispatch` | Possível duplicado raro | Aceito e documentado; tentativas guardam o histórico para auditoria |
| `pg_cron` roda para sempre mesmo sem disparos | migration | Custo de uma chamada por minuto | `trigger_*` sai cedo sem `blast_fn_url`; a função sai cedo sem campanhas `running` |
| Chave de IA ausente/personalização cara | `ai_api_keys` | Custo por destinatário | Só personaliza com chave ativa; fallback para a base; instruções de IA são opcionais |
| Fila grande (milhares) numa única execução | `blast-dispatch` | Estouro de tempo de função | Teto de 30 por tick, restante na próxima execução |
| RLS de tabela nova esquecida | migration | Vazamento entre workspaces | Teste `tests/db/schema-disparo.test.ts` cobre leitura/escrita por papel |
| Baseline de migrações já aplicadas | `supabase_migrations` | `db push` ingenuamente recria objeto | `supabase migration list` antes do push (regra da memória do projeto) |

---

## Tech Decisions

| Decision | Choice | Rationale |
| -------- | ------ | --------- |
| Motor da fila | pg_cron 1 min + Edge Function | Mesmo desenho de `process-agenda-reminders`, já operando em produção |
| Reivindicação de fila | `FOR UPDATE SKIP LOCKED` em transação | Sem coluna extra de `processing`, sem corrida entre ticks |
| Intervalo real dentro do tick | envios espaçados de `interval_seconds`, teto `ceil(60/interval)` | Entrega o intervalo pedido sem cron mais fino |
| Personalização | `completeProvider` + `ai_api_keys` ativa | Reusa o provedor já multiprovider do app |
| Métricas | view diária no banco + agregação dia/semana/mês no cliente | Simples e testável em `tests/db` |
| Nomes de código | `blast_*` / `disparo` na UI | `blast` é o prefixo curto de tabela; a UI fala a língua do usuário |
