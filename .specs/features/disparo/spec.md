# Disparo Specification

## Problem Statement

O TaskVisio envia WhatsApp apenas em mensagens pontuais (lembrete de compromisso, cobrança, tarefa). Não existe nenhuma forma de enviar a mesma mensagem para muitos números com controle de ritmo: hoje isso seria feito à mão, um número por vez, sem limite diário, sem janela de horário e sem registro de quem falhou. O módulo **Disparo** cria essa capacidade — fila de mensagens com intervalo entre envios, limite diário, janela de envio, opção de personalização por IA e métrica de sucesso/falha — usando como transporte, na v1, a conexão agzap já existente.

## Goals

- [ ] Um admin do workspace cria um disparo colando números, definindo mensagem, limite diário, janela (ex.: 08:00–18:00) e intervalo entre mensagens, e ele sai enviando sozinho.
- [ ] Nenhuma mensagem sai fora da janela nem acima do limite diário do próprio disparo.
- [ ] O alternador de IA personaliza a mensagem por destinatário; uma falha de IA nunca trava a fila.
- [ ] Cada destinatário termina como sucesso ou falha, com tentativa registrada, e o painel mostra enviados/falhas por dia, semana e mês.

## Out of Scope

| Feature | Reason |
| ------- | ------ |
| API oficial (WhatsApp Cloud API) | Decisão do usuário: v1 só agzap; a UI já exibe o canal oficial desabilitado. |
| Destinatários vindo de Clientes/Funil | Decisão do usuário: números colados/manual. |
| Envio de mídia (imagem, áudio, documento) | Mensagens de texto; mídia exige outro contrato de envio. |
| Variáveis `{{nome}}` sem IA | Personalização é feita pela IA; template com variáveis fica para depois. |
| Reenvio automático de falhas | Reenvio é ação manual do admin (P2). |
| Multi-canal por campanha | Cada disparo tem um canal fixo. |
| Relacionamento com Clientes/Funil | Sem integração de contatos nesta versão. |
| Desativação/limpeza automática de fila antiga | Sem expiração de dados neste escopo. |

---

## Assumptions & Open Questions

| Assumption / decision | Chosen default | Rationale | Confirmed? |
| --------------------- | --------------- | --------- | ---------- |
| Destinatários | Números colados em textarea, um por linha | Decisão do usuário em 2026-12-04 | y |
| Canal na v1 | Só `agzap`; `whatsapp_cloud` aparece na UI desabilitado ("em breve") | Decisão do usuário em 2026-12-04 | y |
| Personalização com IA | IA reescreve a mensagem **base** por destinatário, com instruções opcionais | Decisão do usuário em 2026-12-04 | y |
| Limite diário e janela | Definidos **por disparo**, sem configuração global | Decisão do usuário em 2026-12-04 | y |
| Fuso da janela e do dia | `America/Sao_Paulo` para janela, limite diário e agregação de métricas | O app inteiro opera em horário de Brasília; a janela 08:00–18:00 é horário local do usuário | y |
| Granularidade do intervalo | O motor roda a cada 1 minuto e envia até `ceil(60 / interval_seconds)` mensagens nesse tick (teto 30), espaçadas pelo intervalo | Entrega `interval_seconds` real sem custo de um cron mais fino | y |
| Quem pode criar/disparar | Apenas admin do workspace (`is_workspace_admin`) ou super admin | Mesma cerca de Automações (MENU-01) e AD-006 | y |
| Chave de IA usada | A `ai_api_keys` ativa do workspace; sem chave, a IA é ignorada e a mensagem base sai | O app já guarda chaves por workspace; sem chave não há como personalizar | y |
| Números inválidos | Ficam na fila como `invalid`, nunca tentam enviar, e não bloqueiam o resto | Um número ruim não pode derrubar o disparo inteiro | y |
| Estatísticas | View por dia no banco, agregação de semana/mês no cliente | Poucos milhares de linhas; mantém o cliente simples | y |
| Estilo de escrita | Código e comentários do módulo em português | Convenção do repositório | y |

**Open questions:** none — all resolved or logged above.

---

## User Stories

### P1: Criar e iniciar um disparo ⭐ MVP

**User Story**: As a admin, I want to paste phone numbers, write one message and set daily limit, time window and interval, so that the app sends them for me without manual work.

**Why P1**: Without creation and start there is no module — every other story depends on a campaign and a queue existing.

**Acceptance Criteria**:

1. WHEN um admin do workspace submeter um disparo com nome, ao menos um número válido, mensagem, limite diário, janela e intervalo THEN o sistema SHALL criar a campanha com status `draft` e um registro de fila por número colado. <!-- event-driven -->
2. WHEN um número colado não normalizar para dígitos com DDD THEN o sistema SHALL gravar o registro da fila como `invalid` com o erro e não SHALL tentar enviá-lo. <!-- unwanted-behavior -->
3. WHEN o mesmo número aparecer mais de uma vez no mesmo disparo THEN o sistema SHALL manter um único registro na fila. <!-- event-driven -->
4. WHEN um usuário que não é admin do workspace tentar criar ou iniciar um disparo THEN o sistema SHALL responder 403 e não SHALL alterar nenhum dado. <!-- unwanted-behavior -->
5. WHEN um admin iniciar um disparo com status `draft` e pelo menos um destinatário `pending` THEN o sistema SHALL mudar o status para `running`. <!-- event-driven -->
6. WHEN um admin iniciar um disparo sem nenhum destinatário `pending` THEN o sistema SHALL responder 400 e manter o status inalterado. <!-- unwanted-behavior -->
7. IF a janela tiver `window_start` maior ou igual a `window_end`, ou `daily_limit` menor que 1, ou `interval_seconds` fora de 10–3600 THEN o sistema SHALL recusar o disparo com 400 sem criar dados. <!-- unwanted-behavior -->
8. WHEN um admin abrir o menu no modo de negócio sendo admin do workspace THEN o sistema SHALL exibir o item **Disparo** apontando para `/pj/disparo`. <!-- event-driven -->
9. IF o usuário não é admin do workspace THEN o item **Disparo** não SHALL aparecer no menu e a rota SHALL responder 403. <!-- unwanted-behavior -->

**Independent Test**: Criar um disparo com 3 números (1 inválido, 1 duplicado), iniciar e ver `running` com 2 registros `pending` + 1 `invalid`.

---

### P1: Fila de mensagens com janela, limite e intervalo ⭐ MVP

**User Story**: As a admin, I want the queue to respect my time window, daily limit and spacing so that sends look human and never exceed what I allowed.

**Why P1**: This is the core control the user asked for; without it the module is a firehose.

**Acceptance Criteria**:

1. WHILE o relógio em `America/Sao_Paulo` estiver fora do intervalo `[window_start, window_end)` THEN o motor SHALL não enviar nenhuma mensagem daquele disparo. <!-- state-driven -->
2. WHEN a contagem de mensagens `sent` do disparo no dia corrente em `America/Sao_Paulo` atingir `daily_limit` THEN o motor SHALL não enviar mais nenhuma mensagem daquele disparo até o próximo dia. <!-- event-driven -->
3. WHILE o disparo estiver `running` e dentro da janela THEN o motor SHALL enviar no máximo `ceil(60 / interval_seconds)` mensagens por execução, com teto de 30, e SHALL respeitar `interval_seconds` entre envios consecutivos do mesmo disparo. <!-- state-driven -->
4. WHEN duas execuções do motor roderem ao mesmo tempo THEN cada destinatário SHALL ser selecionado por no máximo uma delas. <!-- event-driven -->
5. WHEN um destinatário for enviado com sucesso THEN o sistema SHALL gravar status `sent`, preencher `sent_at` e registrar uma tentativa `sent`. <!-- event-driven -->
6. WHEN o agzap recusar a chamada ou não responder dentro de 10 segundos THEN o sistema SHALL gravar status `failed` com o detalhe do erro e registrar uma tentativa `failed`. <!-- event-driven -->
7. WHILE o disparo estiver `paused`, `completed` ou `cancelled` THEN o motor SHALL não enviar mensagens dele. <!-- state-driven -->
8. WHEN não houver nenhuma campanha `running` THEN o motor SHALL terminar a execução sem erro e sem enviar nada. <!-- event-driven -->
9. IF o segredo `x-notify-secret` não corresponder ao configurado THEN o motor SHALL responder 401 e não SHALL enviar nada. <!-- unwanted-behavior -->

**Independent Test**: Campanha com janela 08:00–18:00, limite 5 e intervalo 30s → fora da janela nada sai; dentro da janela saem 5 e param.

---

### P1: Alternador de mensagem com IA ⭐ MVP

**User Story**: As a admin, I want to toggle between the plain message and an AI-rewritten version, so that I can choose between speed and personalization.

**Why P1**: Explicitly requested; changes what is written into every sent message.

**Acceptance Criteria**:

1. WHERE `use_ai` for `false` THEN o sistema SHALL enviar a `message_base` exatamente como escrita, sem chamada de IA. <!-- optional-feature -->
2. WHERE `use_ai` for `true` THEN o sistema SHALL enviar, por destinatário, uma mensagem gerada pela IA a partir de `message_base`, `ai_instructions` e o número/identificador do destinatário. <!-- optional-feature -->
3. IF a chamada de IA falhar, retornar erro ou estourar 10 segundos THEN o sistema SHALL enviar a `message_base` e marcar o registro com `ai_fallback` verdadeiro. <!-- unwanted-behavior -->
4. WHERE `use_ai` for `true` e não existir chave de IA ativa no workspace THEN o sistema SHALL enviar a `message_base` e marcar `ai_fallback` verdadeiro. <!-- optional-feature -->
5. WHEN um admin criar um disparo com IA ligada e a pré-visualização for solicitada THEN o sistema SHALL devolver uma amostra da mensagem personalizada. <!-- event-driven -->
6. IF a IA devolver texto vazio THEN o sistema SHALL usar a `message_base` e marcar `ai_fallback` verdadeiro. <!-- unwanted-behavior -->

**Independent Test**: Disparo com IA ligada, chave ativa e um destinatário → `message_final` difere da base; sem chave → igual à base com `ai_fallback`.

---

### P1: Falhas, sucesso e métricas ⭐ MVP

**User Story**: As a admin, I want to see how many messages succeeded, how many failed, and how many were sent per day, week and month.

**Why P1**: Explicitly requested; without it there is no way to know whether a blast worked.

**Acceptance Criteria**:

1. WHEN um admin abrir o painel de métricas THEN o sistema SHALL exibir o total de enviados, o total de falhas e a taxa de sucesso do período selecionado. <!-- event-driven -->
2. WHEN um admin alternar o período para dia, semana ou mês THEN o sistema SHALL exibir os totais agregados pelo período escolhido. <!-- event-driven -->
3. WHEN as métricas forem calculadas THEN a agrupação de dias SHALL usar o fuso `America/Sao_Paulo`. <!-- ubiquitous -->
4. WHEN o painel exibir a série diária THEN cada dia SHALL mostrar enviados e falhas daquele dia. <!-- event-driven -->
5. WHEN um destinatário terminar `invalid` THEN ele SHALL contar como falha em nenhum caso e SHALL ser contado à parte como inválido. <!-- event-driven -->
6. WHEN o disparo estiver em andamento THEN a lista SHALL mostrar o progresso (enviados, pendentes, falhas) sem recarregar a página inteira. <!-- event-driven -->

**Independent Test**: 3 enviados, 1 falha, 1 inválido → painel mostra 3 enviados, 1 falha, 1 inválido, 75% de sucesso.

---

### P2: Controlar o disparo em andamento

**User Story**: As a admin, I want to pause, resume, cancel and retry failed messages, so that I can react when something goes wrong.

**Why P2**: Operação básica de qualquer fila; não impede o primeiro envio.

**Acceptance Criteria**:

1. WHEN um admin pausar um disparo `running` THEN o sistema SHALL mudar o status para `paused` e o motor SHALL parar de enviá-lo. <!-- event-driven -->
2. WHEN um admin retomar um disparo `paused` THEN o sistema SHALL mudar o status para `running`. <!-- event-driven -->
3. WHEN um admin cancelar um disparo THEN o sistema SHALL mudar o status para `cancelled` e marcar todos os destinatários `pending` como `skipped`. <!-- event-driven -->
4. WHEN o último destinatário `pending` de um disparo `running` terminar THEN o sistema SHALL mudar o status para `completed`. <!-- event-driven -->
5. WHEN um admin pedir reenvio das falhas THEN o sistema SHALL devolver os destinatários `failed` para `pending` com `available_at` igual ao agora. <!-- event-driven -->
6. IF uma transição de status for inválida (ex.: retomar um disparo `cancelled`) THEN o sistema SHALL responder 400 e não SHALL alterar dados. <!-- unwanted-behavior -->

**Independent Test**: Rodar até terminar, reenviar falhas, retomar e ver a fila voltar a esvaziar.

---

### P2: Canal oficial/não oficial na tela

**User Story**: As a admin, I want the form to show both channels so that the official API is visibly planned, even though only agzap sends today.

**Why P2**: Compromisso do usuário para a v1: a UI já prevê os dois.

**Acceptance Criteria**:

1. WHEN o formulário de disparo exibir os canais THEN o sistema SHALL mostrar **Agzap** selecionável e **WhatsApp Cloud API** desabilitado com o rótulo "em breve". <!-- event-driven -->
2. WHEN um disparo for criado THEN o canal gravado SHALL ser `agzap`. <!-- ubiquitous -->
3. IF um valor de canal diferente de `agzap` chegar ao banco THEN a restrição SHALL recusar a gravação. <!-- unwanted-behavior -->

**Independent Test**: Abrir o formulário, ver os dois canais, criar e conferir `channel = 'agzap'`.

---

### P2: Agendamento de início

**User Story**: As an admin, I want to schedule when a blast starts, so that I can prepare it today and have it run tomorrow morning.

**Why P2**: Natural complemento da janela; não bloqueia o envio imediato.

**Acceptance Criteria**:

1. WHEN um admin definir `starts_at` no futuro THEN o motor SHALL não enviar nada antes desse horário. <!-- state-driven -->
2. WHEN `starts_at` não for informado THEN o disparo SHALL começar a enviar assim que ficar `running`. <!-- event-driven -->

**Independent Test**: `starts_at` +1h → nada sai agora; depois do horário, sai.

---

### P3: Detalhe da fila

**User Story**: As an admin, I want to inspect the queue of a campaign, so that I can see exactly which number got what and why it failed.

**Why P3**: Depuração; a lista já mostra o resumo.

**Acceptance Criteria**:

1. WHEN um admin abrir o detalhe de um disparo THEN o sistema SHALL listar os destinatários com status, horário do envio e mensagem enviada. <!-- event-driven -->
2. WHEN um destinatário tiver tentativas registradas THEN o sistema SHALL exibir cada tentativa com status e detalhe. <!-- event-driven -->

---

## Edge Cases

- IF `window_start` >= `window_end` THEN o sistema SHALL recusar o disparo com 400.
- IF a janela cruza a meia-noite (ex.: 22:00–06:00) THEN o sistema SHALL recusar com 400 na v1 (janela deve começar e terminar no mesmo dia).
- IF `interval_seconds` < 10 ou > 3600 THEN o sistema SHALL recusar com 400.
- IF todos os números colados forem inválidos THEN o iniciar SHALL responder 400 sem mudar o status.
- IF `AGZAP_TOKEN`/`AGZAP_URL` não estiverem configurados THEN cada envio SHALL terminar `failed` com o detalhe `AGZAP_URL/AGZAP_TOKEN não configurados`, sem travar o motor.
- IF a fila tiver mais destinatários do que o teto do tick THEN o motor SHALL enviar só o teto e deixar o restante `pending` para a próxima execução.
- IF um destinatário já estiver `sent` e o reenvio de falhas for pedido THEN ele não SHALL voltar para a fila.
- WHEN o dia virar em `America/Sao_Paulo` THEN a contagem do limite diário SHALL zerar e o motor SHALL retomar.

---

## Requirement Traceability

| Requirement ID | Story | Phase | Status |
| -------------- | ----- | ----- | ------- |
| BLAST-01 | P1: Criar e iniciar | Design | Implementing |
| BLAST-02 | P1: Fila, janela, limite, intervalo | Design | Implementing |
| BLAST-03 | P1: Alternador de IA | Design | Implementing |
| BLAST-04 | P1: Falhas, sucesso e métricas | Design | Implementing |
| BLAST-05 | P2: Controlar o disparo | Design | Pending |
| BLAST-06 | P2: Canal oficial/não oficial | Design | Implementing |
| BLAST-07 | P2: Agendamento de início | Design | Pending |
| BLAST-08 | P3: Detalhe da fila | Design | Pending |

**Coverage:** 8 total, 8 mapped to tasks, 0 unmapped

---

## Success Criteria

- [ ] Um admin cria, inicia e acompanha um disparo de 100 números sem tocar em nada além do formulário.
- [ ] Nenhuma mensagem sai fora da janela nem acima do limite diário em uma execução do motor.
- [ ] Toda mensagem termina como `sent`, `failed` ou `invalid`, e o painel fecha a conta (enviados + falhas + inválidos = total da fila).
- [ ] `npm run test`, `npm run test:db`, `npx tsc --noEmit` e `npm run build` passam.
