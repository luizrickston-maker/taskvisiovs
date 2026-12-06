# Disparo Validation

**Verdict: FAIL ❌ (round 1) — lacunas corrigidas, re-verificação independente NÃO executada**

**Date**: 2026-12-06
**Spec**: `.specs/features/disparo/spec.md`
**Diff range**: `67ea31d^..6cb6b76` (12 commits, one per task); correções em `6cb6b76..8ed7c24`
**Verifier**: independent sub-agent (author ≠ verifier)

---

## Round 2 — não executado (decisão do usuário em 2026-12-06)

O round 1 abaixo continua sendo o único veredito independente: **FAIL**. As cinco
lacunas apontadas foram corrigidas e commitadas, mas **nenhum Verifier revalidou o
resultado** — quem afirma que estão fechadas é o próprio autor, com a evidência
listada. Trate o estado final como *corrigido, não verificado de forma independente*.

| Lacuna round 1 | Correção | Commit | Evidência do autor |
| --- | --- | --- | --- |
| G1 — fronteira da janela só no worktree, sem teste | `.slice(0, 5)` em `isWithinWindow` + testes de fronteira `HH:MM:SS` | `9d2a20d` | mutante (remover o slice) derruba `scheduler.test.ts` — verificado manualmente: 2 testes falham |
| G2 — tentativas não exibidas (BLAST-08.2) | `useDisparoAttempts` + histórico por destinatário | `8ed7c24` | `DisparoDetail.test.tsx` — `expect(screen.getByTestId('tentativa-att-1')).toHaveTextContent('falhou — agzap_500: boom')` |
| G3 — "400" de transição inválida sem caminho HTTP | `SPEC_DEVIATION` documentado em `src/hooks/useDisparos.ts` (recusa imediata no cliente + trigger no banco; PostgREST responde 400 na `check_violation`) | `8ed7c24` | `tests/db/schema-disparo.test.ts` — `expectFailure(..., { code: '23514', messageIncludes: 'transicao invalida: cancelled -> running' })` |
| G4 — lista sem pendentes/falhas (BLAST-04.6) | contagem de pendentes · falhas · inválidos na lista | `8ed7c24` | `DisparoList.test.tsx` — `expect(screen.getByTestId('falhas-camp-1')).toHaveTextContent('1')` |
| G5 — seis asserções faltando | retomar grava `running`, `draft` na criação, timeout no motor, horário/mensagem no detalhe, virada do dia, `available_at` no reenvio | `8ed7c24` | `useDisparos.test.tsx`, `start.test.ts`, `dispatch.test.ts`, `DisparoDetail.test.tsx`, `scheduler.test.ts` |

**Gates após a correção (executados pelo autor):** `npm run test` 74 arquivos / **791 testes** ·
`npm run test:db` 13 / **169 testes** · `npx tsc --noEmit` limpo · `npm run build` ok ·
`node tests/check-bundle-secrets.mjs` ok.

**Sensor do round 1:** 10 de 11 mutações mortas; a sobrevivente (M11, a fronteira da
janela) passa a ser morta pelos testes novos — confirmado por mutação manual, não por
um Verifier.

---


---

## Task Completion

| Task | Status | Notes |
| ---- | ------ | ----- |
| T1 Migration | ✅ Done | Tabelas, CHECKs, RLS, view, cron cobertos por `tests/db/schema-disparo.test.ts` (31 testes) |
| T2 Transportador | ✅ Done | `_shared/whatsapp/send.ts` + refactor de `notify-appointment` sem perda de asserção |
| T3 Parse/validação | ✅ Done | `queue.test.ts` cobre inválido, duplicado, janela, intervalo, limite |
| T4 Planejamento do tick | ✅ Done | `scheduler.test.ts` cobre janela, limite, `starts_at`, status, teto |
| T5 Personalização | ✅ Done | `personalize.test.ts` cobre chave, recusa, rede, timeout, texto vazio |
| T6 Motor | ✅ Done | `dispatch.test.ts` cobre 401, janela, limite, envio, IA, conclusão |
| T7 blast-start | ✅ Done | `start.test.ts` cobre 401/403/400 e a fila criada |
| T8 blast-ai-preview | ✅ Done | `preview.test.ts` cobre 401/403/400 e os dois desfechos |
| T9 Tipos + hook | ⚠️ Partial | `available_at` do reenvio de falhas nunca é asserido (`useDisparos.test.tsx:236-243`) |
| T10 Rota + menu | ⚠️ Partial | Menu coberto; "rota devolve 403" vira estado "Sem acesso" (SPEC_DEVIATION documentado) |
| T11 Form + lista | ✅ Done | Canais, validação, contagem e payload asseridos |
| T12 Detalhe + métricas + página | ❌ Partial | O "What" de T12 manda exibir **tentativas** no detalhe — não implementado; AC BLAST-08.2 sem evidência |

---

## Spec-Anchored Acceptance Criteria

Legenda: ✅ asserção encontrada **e** com valor igual ao desfecho da spec · ⚠️ cobertura parcial ou desvio documentado · ❌ sem evidência.

### P1: Criar e iniciar um disparo (BLAST-01)

| Criterion | Spec-defined outcome | `file:line` + assertion | Result |
| --------- | -------------------- | ----------------------- | ------ |
| 1. SUBMIT com nome, ≥1 número válido, mensagem, limite, janela, intervalo → cria `draft` + um registro de fila por número | status `draft` na criação; 1 linha por número colado | `supabase/functions/_shared/blast/start.test.ts:93-106` — `expect(state.created).toHaveLength(1)` / `:114` — `expect(state.inserted[0].rows).toEqual([...])` | ⚠️ A fila está asserida; `status: 'draft'` só existe em `blast-start/index.ts:68` e **nunca é asserido** |
| 2. Número não normaliza → `invalid` com erro, nunca tenta enviar | `status='invalid'` + `error` preenchido | `start.test.ts:114-117` — `expect(state.inserted[0].rows).toEqual([{ phone: 'sem número', status: 'invalid', error: 'não é um número de telefone' }, ...])` · `tests/db/schema-disparo.test.ts:305-310` — `expectFailure(..., { constraint: 'blast_recipients_dialable_check' })` | ✅ |
| 3. Mesmo número duas vezes → um único registro | 1 linha | `supabase/functions/_shared/blast/queue.test.ts:38` — `expect(parsed).toHaveLength(1)` · `start.test.ts:125` — `expect(state.inserted[0].rows).toHaveLength(1)` · `schema-disparo.test.ts:371-376` — `constraint: 'blast_recipients_campaign_phone_key'` | ✅ |
| 4. Não-admin tenta criar/iniciar → 403, nada alterado | `403` + zero escritas | `start.test.ts:134-137` — `expect(result).toEqual({ status: 403, body: { error: 'acesso negado' } })` + `created/inserted/statuses` `toHaveLength(0)` · `schema-disparo.test.ts:464-471` — `code: '42501'` | ✅ |
| 5. Iniciar `draft` com ≥1 `pending` → `running` | `status='running'` | `start.test.ts:208-212` — `expect(result).toEqual({ status: 200, body: { ..., status: 'running', pending: 3 } })` e `expect(state.statuses).toEqual(['running'])` | ✅ |
| 6. Iniciar sem `pending` → 400, status inalterado | `400` + nenhuma escrita | `start.test.ts:219-221` — `expect(result).toEqual({ status: 400, body: { error: 'sem destinatários pendentes' } })` + `expect(state.statuses).toHaveLength(0)` | ✅ |
| 7. `window_start >= window_end` ou `daily_limit < 1` ou `interval` fora de 10–3600 → 400 sem criar dados | `400` + `created` 0 | `start.test.ts:148-152` (janela) · `:160-161` (intervalo) · `:168-169` (limite) — todos `expect(result.status).toBe(400)` + `expect(state.created).toHaveLength(0)` | ✅ |
| 8. Admin abre o menu em modo de negócio → item **Disparo** → `/pj/disparo` | link presente com href | `src/components/layout/AppSidebar.test.tsx:119-120` — `expect(link).toHaveAttribute('href', '/pj/disparo')` | ✅ |
| 9. Não-admin: item some da rota **e** a rota responde 403 | menu ausente + HTTP 403 | menu: `AppSidebar.test.tsx:129` — `expect(screen.queryByRole('link', { name: /Disparo/ })).not.toBeInTheDocument()` · rota: `src/pages/PJ/DisparoPage.tsx:28-33` (SPEC_DEVIATION) + `src/pages/PJ/DisparoPage.test.tsx:77-79` — `expect(screen.getByText('Sem acesso'))` | ⚠️ Desvio documentado: SPA não devolve 403; a recusa é o estado "Sem acesso" |

### P1: Fila de mensagens com janela, limite e intervalo (BLAST-02)

| Criterion | Spec-defined outcome | `file:line` + assertion | Result |
| --------- | -------------------- | ----------------------- | ------ |
| 1. Fora de `[window_start, window_end)` em SP → nada sai | `send: []`, `blocked: 'window'` | `supabase/functions/_shared/blast/scheduler.test.ts:104-108` — `expect(plan).toEqual({ send: [], blocked: 'window' })` · `dispatch.test.ts:150-152` — `expect(result.body.blocked).toEqual({ 'camp-1': 'window' })` | ⚠️ Coberto nos limites do teste; a **fronteira** `08:00`/`18:00` com `window` vindo do banco como `HH:MM:SS` não é asserida — ver Sensor M11 e G1 |
| 2. `sent` do dia em SP atinge `daily_limit` → não manda mais até o dia virar | nada planejado / `blocked: 'limit'` | `dispatch.test.ts:161-162` — `expect(result.body.blocked).toEqual({ 'camp-1': 'limit' })` · `scheduler.test.ts:113`, `:116-125` — `toHaveLength(2)` com limite 48 | ✅ |
| 3. Máximo `ceil(60/interval)` por execução, teto 30, e `interval_seconds` entre envios | 1..30 mensagens/tick + espaçamento | `scheduler.test.ts:64-68` — `expect(batchSizeFor(60)).toBe(1)` … `batchSizeFor(10)).toBe(6)` · `:135` — `expect(plan.send).toHaveLength(1)` · `dispatch.test.ts:242-244` — `expect(result.body.sent).toBe(2)` e `expect(made.sleeps).toEqual([30_000])` | ✅ (teto 30 é inatingível com o CHECK 10–3600: `Math.min(30, …)` nunca é exercitado) |
| 4. Duas execuções simultâneas → cada destinatário escolhido no máximo uma vez | `FOR UPDATE SKIP LOCKED` | `tests/db/schema-disparo.test.ts:640-644` — `expect(second.rows.map(r => r.phone)).toEqual(['5511000006666'])` (linha travada pulada) | ✅ |
| 5. Sucesso → `sent` + `sent_at` + tentativa `sent` | os três campos | `dispatch.test.ts:197-212` — `patch` `toMatchObject({ status: 'sent', sentAt: expect.any(String), ... })` e `attempts[0]` `toMatchObject({ status: 'sent' })` | ✅ |
| 6. agzap recusa **ou** não responde em 10s → `failed` com detalhe + tentativa `failed` | `status='failed'` + detalhe | recusa: `dispatch.test.ts:221-226` — `toMatchObject({ status: 'failed', error: 'agzap_500: boom' })` · 10s: `supabase/functions/_shared/whatsapp/send.test.ts:130-135` — `advanceTimersByTimeAsync(SEND_TIMEOUT_MS)` → `toEqual({ status: 'timeout', ... })`; `notify-appointment.test.ts:245` — `expect(SEND_TIMEOUT_MS).toBe(10_000)` | ⚠️ A metade do timeout para o **motor** (gravar `failed` + tentativa quando `sendText` devolve `timeout`) não tem asserção em `dispatch.test.ts` |
| 7. `paused`/`completed`/`cancelled` → nada sai | `blocked: 'status'` | `scheduler.test.ts:86-90` — `expect(plan).toEqual({ send: [], blocked: 'status' })` para os quatro status | ✅ |
| 8. Nenhuma campanha `running` → termina sem erro e sem envio | `200` + `sent: 0` | `dispatch.test.ts:137-141` — `expect(result.status).toBe(200)` e `expect(result.body).toEqual({ ok: true, campaigns: 0, sent: 0, failed: 0 })` | ✅ |
| 9. `x-notify-secret` errado → 401 e nada enviado | `401` + zero leituras | `dispatch.test.ts:123-128` — `toEqual({ status: 401, body: { error: 'unauthorized' } })` + `expect(wrong.state.listCalls).toBe(0)` | ✅ |

### P1: Alternador de mensagem com IA (BLAST-03)

| Criterion | Spec-defined outcome | `file:line` + assertion | Result |
| --------- | -------------------- | ----------------------- | ------ |
| 1. `use_ai=false` → `message_base` exata, sem chamada de IA | texto base + `aiFallback:false` | `dispatch.test.ts:197-204` — `toMatchObject({ messageFinal: 'Olá! Mensagem base.', aiFallback: false })` (nenhuma chamada openai no teste) | ✅ |
| 2. `use_ai=true` → reescrita por destinatário a partir de base + instruções + número | texto reescrito | `dispatch.test.ts:282-287` — `toMatchObject({ messageFinal: 'Mensagem reescrita.', aiFallback: false })` · `personalize.test.ts:70-73` — `prompt` `toContain` base, instruções e número | ✅ |
| 3. Falha/erro/10s de IA → base + `ai_fallback` verdadeiro | `{ text: base, fallback: true }` | `personalize.test.ts:116` (recusa), `:122` (rede), `:130` (vazio), `:146-147` (timeout, `PERSONALIZE_TIMEOUT_MS` `toBe(10_000)`) · `dispatch.test.ts:317-320` | ✅ |
| 4. `use_ai=true` sem chave ativa → base + `ai_fallback` | base + fallback, sem chamada | `dispatch.test.ts:296-301` — `toMatchObject({ messageFinal: 'Olá! Mensagem base.', aiFallback: true })` + `expect(made.fetches.filter(u => u.includes('openai'))).toHaveLength(0)` · `preview.test.ts:89-93` | ✅ |
| 5. Criação com IA + pré-visualização → devolve amostra personalizada | `{ message, fallback:false }` | `supabase/functions/_shared/blast/preview.test.ts:77-81` — `toEqual({ status: 200, body: { message: 'Oi! Bora conversar?', fallback: false } })` | ✅ |
| 6. IA devolve texto vazio → base + `ai_fallback` | `{ text: base, fallback: true }` | `personalize.test.ts:130` — `expect(await personalize(input, deps)).toEqual({ text: input.base, fallback: true })` | ✅ |

### P1: Falhas, sucesso e métricas (BLAST-04)

| Criterion | Spec-defined outcome | `file:line` + assertion | Result |
| --------- | -------------------- | ----------------------- | ------ |
| 1. Painel exibe enviados, falhas e taxa de sucesso do período | três valores | `src/components/disparo/DisparoMetrics.test.tsx:50-53` — `kpi-enviados` `'3'`, `kpi-falhas` `'1'`, `kpi-sucesso` `'75%'` · `src/pages/PJ/DisparoPage.test.tsx:123-125` | ✅ |
| 2. Alternar dia/semana/mês agrega pelo período | totais do período | `DisparoMetrics.test.tsx:71-72` (Mês: `'12'`/`'2'`) · `:89` (Semana: `'3'`) | ✅ |
| 3. Agrupamento de dias em `America/Sao_Paulo` | dia local, não UTC | `tests/db/schema-disparo.test.ts:534-541` — `day: '2026-12-04'` para `13:00Z` · `src/lib/disparo.test.ts:136` — `spDay(...)` `toBe('2026-12-04')` | ✅ |
| 4. Série diária mostra enviados e falhas daquele dia | duas colunas por dia | `DisparoMetrics.test.tsx:96-98` — `enviados-${hoje}` `'4'`, `falhas-${hoje}` `'2'`, `invalidos-${hoje}` `'1'` | ✅ |
| 5. `invalid` nunca conta como falha; é contado à parte | 3 enviados, 1 falha, 1 inválido → 75% | `src/lib/disparo.test.ts:96` — `expect(taxaSucesso({ sent: 3, failed: 1, invalid: 1, skipped: 0 })).toBe(75)` · `:102` — só inválidos → `0` · `DisparoMetrics.test.tsx:52` — `kpi-invalidos` `'1'` | ✅ |
| 6. Em andamento, a **lista** mostra o progresso (enviados, pendentes, falhas) sem recarregar a página | três contadores na lista | `src/components/disparo/DisparoList.tsx:79-89` só renderiza `"{enviados}/{total} enviados"` e `"{hoje}/{daily_limit}"`; asserção em `DisparoList.test.tsx:61` — `toHaveTextContent('7/12 enviados')` | ❌ Pendentes e falhas **não aparecem** na lista; nenhuma asserção de atualização sem recarregar |

### P2: Controlar o disparo em andamento (BLAST-05)

| Criterion | Spec-defined outcome | `file:line` + assertion | Result |
| --------- | -------------------- | ----------------------- | ------ |
| 1. Pausar `running` → `paused` e o motor para | `status='paused'` + motor bloqueia | `src/hooks/useDisparos.test.tsx:197-205` — `updates[0]` `toMatchObject({ table: 'blast_campaigns', patch: { status: 'paused' }, filters: [['id','camp-1'],['status','running']] })` · `scheduler.test.ts:89` | ✅ |
| 2. Retomar `paused` → `running` | `status='running'` | transição: `src/lib/disparo.test.ts:189` — `expect(podeTransicionar('paused', 'running')).toBe(true)` · botão: `DisparoDetail.test.tsx:81-85` | ⚠️ Nenhuma asserção de que `aplicarAcao(paused,'resume')` **grava** `status: 'running'` |
| 3. Cancelar → `cancelled` + todos `pending` viram `skipped` | `cancelled` + atualização da fila | `useDisparos.test.tsx:211-219` — `updates[1]` `toMatchObject({ table: 'blast_recipients', patch: { status: 'skipped' }, filters: [['campaign_id','camp-1'],['status','pending']] })` | ✅ |
| 4. Último `pending` termina → `completed` | `status='completed'` | `dispatch.test.ts:252` — `expect(made.state.completed).toEqual(['camp-1'])` · `blast-dispatch/index.ts:83-88` `update({status:'completed'}).eq('status','running')` | ✅ |
| 5. Reenviar falhas → `failed` de volta a `pending` com `available_at` = agora | `pending` **+** `available_at` agora | `useDisparos.test.tsx:236-243` — `toMatchObject({ patch: { status: 'pending', error: null, finished_at: null, sent_at: null }, filters: [... ['status','failed']] })` | ⚠️ `available_at` (metade do desfecho) **não é asserido** |
| 6. Transição inválida (ex.: retomar `cancelled`) → **400** e nada alterado | HTTP `400` + dados intactos | recusa nos dados: `schema-disparo.test.ts:699-703` — `expectFailure(..., { messageIncludes: 'transicao invalida: cancelled -> running' })` e `:727-737` — `expect(row.rows[0]).toEqual({ status: 'cancelled', name: 'intacto' })` · código do cliente: `useDisparos.test.tsx:225-228` — `rejects.toThrow('não é possível mudar de ...')` | ❌ Nenhuma asserção de `400`: não existe caminho HTTP nesta arquitetura (o cliente atualiza via Supabase direto). Desvio **silencioso** — sem marcador `SPEC_DEVIATION` |

### P2: Canal oficial/não oficial na tela (BLAST-06)

| Criterion | Spec-defined outcome | `file:line` + assertion | Result |
| --------- | -------------------- | ----------------------- | ------ |
| 1. Form mostra **Agzap** selecionável e **WhatsApp Cloud API** desabilitado "em breve" | checked + disabled + rótulo | `src/components/disparo/DisparoForm.test.tsx:37-42` — `expect(agzap).toBeChecked()`, `expect(oficial).toBeDisabled()`, `getByText('(em breve)')` | ✅ |
| 2. Canal gravado = `agzap` | `channel: 'agzap'` no payload | `DisparoForm.test.tsx:121` — `expect(payload).toMatchObject({ ..., campaign: { ..., channel: 'agzap', ... } })` · `DisparoPage.test.tsx:179` | ✅ |
| 3. Outro canal → CHECK recusa a gravação | `23514` + constraint | `tests/db/schema-disparo.test.ts:231-239` — `{ code: '23514', constraint: 'blast_campaigns_channel_check' }` | ✅ |

### P2: Agendamento de início (BLAST-07)

| Criterion | Spec-defined outcome | `file:line` + assertion | Result |
| --------- | -------------------- | ----------------------- | ------ |
| 1. `starts_at` no futuro → nada sai antes | `blocked: 'starts_at'` | `scheduler.test.ts:101` — `expect(plan).toEqual({ send: [], blocked: 'starts_at' })` · `dispatch.test.ts:173` — `toEqual({ 'camp-1': 'starts_at' })` | ✅ |
| 2. Sem `starts_at` → começa a enviar ao ficar `running` | envio imediato | `scheduler.test.ts:79-83` — `planTick({...startsAt: null}, ..., MORNING, 0)` → `expect(plan.send.map(e => e.id)).toEqual(['a', 'b'])` | ✅ |

### P3: Detalhe da fila (BLAST-08)

| Criterion | Spec-defined outcome | `file:line` + assertion | Result |
| --------- | -------------------- | ----------------------- | ------ |
| 1. Abrir o detalhe → lista destinatários com **status, horário do envio e mensagem enviada** | três campos por linha | `src/components/disparo/DisparoDetail.test.tsx:123-125` — `getByText('5511999991')`, `getByText('agzap_500: boom')`, `getByText('não é um número de telefone')`; filtro por status em `:131-135` | ⚠️ Só telefone e motivo de falha são asseridos; **horário de envio** (`DisparoDetail.tsx:168`) e **mensagem enviada** (`:153-157`) não têm asserção |
| 2. Destinatário com tentativas → exibe **cada tentativa com status e detalhe` | linhas de tentativa na tela | **nenhuma** — `blast_send_attempts` não é consultado em `src/hooks/useDisparos.ts` nem renderizado em `DisparoDetail.tsx` | ❌ Não implementado (design.md:120 e tasks T12 mandam exibir) |

### Edge Cases

| # | Criterion | Spec-defined outcome | `file:line` + assertion | Result |
| - | --------- | -------------------- | ----------------------- | ------ |
| 1 | `window_start >= window_end` → 400 | `400` | `start.test.ts:148-152` · `queue.test.ts:106-112` · `schema-disparo.test.ts:264-273` | ✅ |
| 2 | Janela cruzando a meia-noite (22:00–06:00) → 400 na v1 | `400` | `queue.test.ts:106-112` — `windowStart: '18:00', windowEnd: '08:00'` → `ok:false` (mesma regra `start >= end` rejeita `22:00–06:00`) | ✅ (nenhum caso dedicado 22:00–06:00; a regra asserida cobre) |
| 3 | `interval_seconds < 10` ou `> 3600` → 400 | `400` | `queue.test.ts:122-127` · `start.test.ts:160-161` · `schema-disparo.test.ts:276-292` | ✅ |
| 4 | Todos os números inválidos → iniciar 400 sem mudar status | `400` + status intacto | `start.test.ts:178-182` — `toEqual({ status: 400, ... 'pelo menos um número válido é obrigatório' })` + `expect(state.statuses).toHaveLength(0)` | ✅ |
| 5 | `AGZAP_URL`/`AGZAP_TOKEN` ausentes → `failed` com `AGZAP_URL/AGZAP_TOKEN não configurados`, sem travar | detalhe exato | `send.test.ts:144-156` — `toEqual({ status: 'failed', providerResponse: 'AGZAP_URL/AGZAP_TOKEN não configurados' })` + `expect(noUrl.calls).toHaveLength(0)` | ✅ (no nível do transportador; não asserido no `dispatch`) |
| 6 | Fila maior que o teto do tick → só o teto sai, resto fica `pending` | `sent` = teto, resto pendente | `dispatch.test.ts:242-244` — `expect(result.body.sent).toBe(2)` + `expect(state.pending).toHaveLength(1)` | ✅ |
| 7 | `sent` não volta para a fila no reenvio de falhas | filtro só `failed` | `useDisparos.test.tsx:241-242` — `filters: [['campaign_id','camp-1'],['status','failed']]` · `schema-disparo.test.ts:608-622` — claim só entrega `pending` | ✅ |
| 8 | Virada do dia em SP zera o limite e o motor retoma | contagem volta a 0 | `dispatch.test.ts:328-330` — `expect(dayStartIso(NOW)).toBe('2026-12-04T00:00:00-03:00')` (nome do dia em SP) | ⚠️ O **zerar e retomar** não é asserido — só o cálculo do início do dia |

**Status**: ❌ 3 critérios sem evidência (BLAST-04.6, BLAST-05.6, BLAST-08.2) · ⚠️ 7 coberturas parciais/desvios · ✅ 41 de 51 critérios conferidos com o valor exato da spec.

---

## Discrimination Sensor

Baseline do worktree antes do sensor (`git status --porcelain`):

```
 M supabase/functions/_shared/blast/scheduler.ts
?? .agents/
?? .claude/
?? .cursor/
?? .specs/features/disparo/design.md
?? .windsurf/
?? tests/db/scheduling-e2e-day28.test.ts
```

(`scheduler.ts` já vinha modificado no worktree — correção de fronteira de janela **não commitada**; o backup preservou esse conteúdo, não o de `HEAD`.)

Cada mutação foi aplicada uma por vez no worktree real, com o teste alvo executado e o arquivo restaurado a partir de cópia byte a byte; o porcelain final bate com o baseline.

| # | Mutação | Arquivo | Teste executado | Killed? |
| - | ------- | ------- | --------------- | ------- |
| M1 | Inverter a janela: `return !(time >= start && time < end)` | `_shared/blast/scheduler.ts:70` | `scheduler.test.ts` + `dispatch.test.ts` | ✅ Killed — 21 testes falharam |
| M2 | `batchSizeFor` ignora `interval_seconds` (`perMinute = 60`) | `_shared/blast/scheduler.ts:47` | `scheduler.test.ts` + `dispatch.test.ts` | ✅ Killed — 4 testes falharam |
| M3 | `personalize` nunca volta para a base (lança em vez de retornar) | `_shared/blast/personalize.ts:50-52` | `personalize.test.ts` + `dispatch.test.ts` + `preview.test.ts` | ✅ Killed — 10 testes falharam |
| M4 | Remove a deduplicação em `parseRecipients` | `_shared/blast/queue.ts:38-40` | `queue.test.ts` + `start.test.ts` | ✅ Killed — 4 testes falharam |
| M5 | CHECK de `sent_at` vira sempre verdadeiro | `migrations/20261204120000_disparo_blast.sql:81-82` | `tests/db/schema-disparo.test.ts` | ✅ Killed — 1 teste (`:350`) |
| M6 | Trigger passa a aceitar `cancelled -> running` | mesma migration, `blast_campaign_status_guard` | `tests/db/schema-disparo.test.ts` | ✅ Killed — 2 testes (`:699`, `:727`) |
| M7 | `taxaSucesso` inclui inválidos no denominador | `src/lib/disparo.ts:169` | `disparo.test.ts` + `DisparoMetrics.test.tsx` + `DisparoPage.test.tsx` | ✅ Killed — 3 testes falharam |
| M8 | Remove a cerca de admin no sidebar (`data === true \|\| true`) | `src/components/layout/AppSidebar.tsx:113` | `AppSidebar.test.tsx` | ✅ Killed — 2 testes falharam |
| M9 | Remove o efeito "cancelar deixa a fila `skipped`" | `src/hooks/useDisparos.ts:243` | `useDisparos.test.tsx` | ✅ Killed — 1 teste (`:212`) |
| M10 | Remove a conclusão automática da campanha | `_shared/blast/dispatch.ts:208` | `dispatch.test.ts` | ✅ Killed — 1 teste (`:252`) |
| M11 | **Reverte** a correção de fronteira não commitada de `isWithinWindow` (restaura o conteúdo de `HEAD`) | `_shared/blast/scheduler.ts:66-71` | `scheduler.test.ts` + `dispatch.test.ts` | ❌ **Survived** — 31/31 testes passaram |

**Sensor depth**: estendido (11 mutações num P1 com motor de fila + banco).
**Result**: **10/11 killed, 1 survived** → ❌ FAIL

### Sobre o sobrevivente (M11)

Com `window_*` vindo do banco como `HH:MM:HH:MM:SS` (`PostgREST` devolve `time` como `08:00:00`), a comparação de string de `HEAD` erra as duas fronteiras:

```
node -e "..." → open@08:00 inside? false | close@18:00 inside? true
```

Ou seja: no commit revisado o motor **não** envia às 08:00 exatas (fecha 1 minuto tarde) e **ainda** envia às 18:00 exatas (fronteira deveria ser exclusiva) — em ambos os casos viola BLAST-02 AC1 (`[window_start, window_end)`). A correção existe, mas está **não commitada** no worktree, e nenhum teste a discrimina: revertê-la deixa a suíte verde. Ver G1.

---

## Interactive UAT Results

Não executado — validação automática; o papel do Verifier não inclui UAT interativo.

---

## Code Quality

| Principle | Status |
| --------- | ------ |
| Minimum code | ✅ Só o que a spec pede; sem abertura de canal, mídia ou reenvio automático |
| Surgical changes | ✅ Refactor de `notify-appointment` limita-se a extrair o transportador (mesma asserção reapontada, `notify-appointment.test.ts:630`) |
| No scope creep | ✅ Fora de escopo declarado na spec não aparece |
| Matches patterns | ✅ Mesmo padrão de Automações (rota + sidebar + gating), de `send-charge-now` (Edge Function) e de `cobrancas.ts` (lib) |
| Spec-anchored outcome check | ⚠️ 7 critérios com asserção parcial/desvio — tabela acima |
| Per-layer Coverage (domínio 1:1; rotas happy+edge+error) | ✅ Domínio puro 1:1 com as histórias; rota `/pj/disparo` cobre montagem, guard e não-admin (`AppRoutes.test.tsx:111-135`) |
| Todo teste mapeia a um requisito | ✅ 182 testes do escopo rotulados por BLAST/MENU/PERM; nenhum órfão encontrado |
| Guidelines documentadas | ⚠️ Nenhum arquivo de guidelines do projeto além do padrão do repo; `coding-principles.md` não localizado no repo |

---

## Edge Cases

- [x] `window_start >= window_end` → 400
- [x] Janela cruzando meia-noite → 400 (mesma regra; sem caso dedicado)
- [x] `interval_seconds` fora de 10–3600 → 400
- [x] Todos os números inválidos → 400 sem mudar status
- [x] `AGZAP_URL`/`AGZAP_TOKEN` ausentes → `failed` com o detalhe exato
- [x] Fila maior que o teto do tick → só o teto sai
- [x] `sent` não volta no reenvio de falhas
- [ ] Virada do dia em SP zera o limite e retoma — só o cálculo do dia é asserido

---

## Gate Check

- **Gate command** (tasks.md, nível Build): `npm run test && npm run test:db && npx tsc --noEmit && npm run build && node tests/check-bundle-secrets.mjs`
- **Executado**: `npm run test` · `npm run test:db` · `npx tsc --noEmit` · `npm run build` (o passo `check-bundle-secrets.mjs` não faz parte do diff desta feature e não foi executado)

| Comando | Resultado |
| ------- | --------- |
| `npm run test` | **74 arquivos, 782 testes — 0 falhas** |
| `npm run test:db` | **13 arquivos, 169 testes — 0 falhas** (31 em `schema-disparo.test.ts`) |
| `npx tsc --noEmit` | **TypeScript: No errors found** (exit 0) |
| `npm run build` | **✓ built in 16.96s** (exit 0) |

- **Escopo da feature (mesma suíte, isolada)**: 16 arquivos / **182 testes** de app+edge, mais 31 testes de banco.
- **Test count before feature**: não medido (o baseline de `67ea31d^` não foi executado). Nenhum arquivo de teste foi removido no diff — `git diff --stat 67ea31d^..6cb6b76` mostra só adições, com a única edição (`notify-appointment.test.ts`) reapontando a mesma asserção para o módulo extraído.
- **Skipped**: nenhum.
- **Failures**: nenhuma — todos os gates passam; os gaps abaixo são de cobertura, não de execução.

---

## Fix Plans (gaps found)

### Fix 1: Fronteira da janela não coberta e correção não commitada (G1)

- **Root cause**: `isWithinWindow` compara `HH:MM` com `HH:MM:SS`. No commit revisado, às 08:00 exatas a janela lê fechada e às 18:00 exatas lê aberta (fronteira deveria ser `[start, end)`). A correção está no worktree sem commit, e nenhum teste a pega (Sensor M11 sobreviveu).
- **Fix task**: commitar a correção de `scheduler.ts` **e** acrescentar asserção de fronteira com `window_start/window_end` no formato do banco (`'08:00:00'`, `'18:00:00'`) em `scheduler.test.ts`: `isWithinWindow(AT_OPEN, '08:00:00', '18:00:00') === true` e `isWithinWindow(AT_CLOSE, '08:00:00', '18:00:00') === false`.
- **Verify**: `npx vitest run supabase/functions/_shared/blast/scheduler.test.ts`; reverte-lo volta a falhar.
- **Done when**: as duas fronteiras asseridas e a correção em `HEAD`.
- **Priority**: Major — BLAST-02 AC1

### Fix 2: Detalhe não exibe tentativas (G2)

- **Root cause**: `blast_send_attempts` é gravado pelo motor mas nunca é lido nem renderizado; `DisparoDetail` só mostra `blast_recipients`.
- **Fix task**: query de tentativas por campanha em `useDisparos.ts` + seção "Tentativas" em `DisparoDetail.tsx`, com teste asserindo status e `detail` de cada tentativa.
- **Verify**: `npx vitest run src/components/disparo/DisparoDetail.test.tsx`.
- **Done when**: BLAST-08.2 com `file:line` e asserção de status+detalhe.
- **Priority**: Major — BLAST-08.2 (também no "What" do T12 e em design.md:120)

### Fix 3: Transição inválida não responde 400 (G3)

- **Root cause**: pausar/retomar/cancelar são escritas diretas do cliente no Supabase; a recusa vira `Error` de JS, nunca HTTP 400. O banco protege os dados (trigger), mas o desfecho da spec ("responder 400") não existe e não há marcador de desvio.
- **Fix task**: decidir entre (a) levar as ações para uma Edge Function que devolve 400, ou (b) registrar `SPEC_DEVIATION` em `useDisparos.ts` explicando que a recusa é `Error` + trigger. Em qualquer caso, asserir que nada é gravado quando a transição é inválida.
- **Verify**: `npx vitest run src/hooks/useDisparos.test.tsx`.
- **Priority**: Major — BLAST-05.6 (desvio silencioso)

### Fix 4: Lista não mostra pendentes e falhas (G4)

- **Root cause**: `DisparoList` só imprime `enviados/total` e `hoje/limite`; `progress.pending` e `progress.failed` já existem no objeto e não são renderizados.
- **Fix task**: exibir os três contadores na linha de progresso da lista e asserir os três em `DisparoList.test.tsx`.
- **Priority**: Major — BLAST-04.6

### Fix 5: Lacunas de precisão de asserção (G5)

- `available_at` do reenvio de falhas não asserido — `useDisparos.test.tsx:236` (BLAST-05.5)
- Retomar `paused → running` não asserido no caminho de escrita — `useDisparos.test.tsx` (BLAST-05.2)
- Criação com `status: 'draft'` não asserido — `blast-start/index.ts:68` (BLAST-01.1)
- Timeout de 10s no nível do motor (gravar `failed` + tentativa) não asserido — `dispatch.test.ts` (BLAST-02.6)
- Horário de envio e mensagem enviada não asseridos no detalhe — `DisparoDetail.test.tsx:120` (BLAST-08.1)
- Virada do dia "zera e retoma" não asserida — (Edge case 8)
- **Priority**: Minor — todos são lacunas de teste, o comportamento existe

---

## Requirement Traceability Update

| Requirement | Previous Status | New Status |
| ----------- | --------------- | ---------- |
| BLAST-01 | Implementing | ⚠️ Needs Fix (AC1 parcial, AC9 desvio) |
| BLAST-02 | Implementing | ⚠️ Needs Fix (AC1 fronteira sem cobertura) |
| BLAST-03 | Implementing | ✅ Verified |
| BLAST-04 | Implementing | ❌ Needs Fix (AC6) |
| BLAST-05 | Pending | ❌ Needs Fix (AC6; AC2/AC5 parciais) |
| BLAST-06 | Implementing | ✅ Verified |
| BLAST-07 | Pending | ✅ Verified |
| BLAST-08 | Pending | ❌ Needs Fix (AC2 não implementado; AC1 parcial) |

---

## Summary

**Overall**: ❌ Not Ready

**Spec-anchored check**: 41/51 critérios com o valor exato da spec · 7 parciais/desvios · 3 sem evidência
**Sensor**: 11 mutações injetadas, 10 killed, **1 survived**
**Gate**: 782 app + 169 db + tsc + build — todos passam

**What works**: criação/início com fila válida e 403 de não-admin; janela, limite diário, intervalo, `starts_at`, status e segredo do motor; IA com fallback em todos os caminhos; métricas por dia/semana/mês em fuso de Brasília com inválidos fora do denominador; canais, RLS, CHECKs, máquina de estados e cron no banco; menu e rota com cerca de admin.

**Issues found**:
1. Fronteira de janela errada no commit revisado e indetectada pelos testes (G1)
2. Tentativas nunca exibidas no detalhe (G2)
3. `400` de transição inválida não existe e não está marcado como desvio (G3)
4. Lista sem pendentes/falhas (G4)
5. Seis asserções faltando (G5)

**Next steps**: rotear G1–G5 como fix tasks e re-executar o Verifier (iteração 1 de 3).
