# IA empresarial e Telegram

O executor `business-ai` opera no servidor. O chat PJ deixa de interpretar tokens de acao no navegador. O Telegram usa o mesmo agente, identificado por um vinculo entre usuario Telegram, usuario Supabase e workspace.

## Capacidades implementadas

- Catalogo consultavel de recursos empresariais, schemas e operacoes list/create/update/delete.
- Clientes, projetos, categorias, etapas, tarefas, pipeline, metas, equipe, custos, investimentos, precificacao, planos, produtos/servicos, editorial, conteudos, briefings, processos, caixa, contas a pagar, distribuicao e preferencias operacionais.
- Roteiros e agenda propria do gestor seguem o armazenamento ja utilizado pelo app. `time_blocks` continua restrita ao proprio usuario; sua RLS nao foi relaxada.
- Configuracao de workspace limitada a nome, InfiniteTag e preferencias de notificacao/cadencia. Nao permite alterar proprietario, assinatura ou administracao global.
- `workflow: import_project_plan` importa plano v1.0 pela RPC existente.
- `workflow: settle_charge` realiza baixa manual, entrada no caixa e rateio na mesma transacao. Uma cobranca ja paga nao gera outra entrada.
- `workflow: delegate_process` cria instancia, etapas e tarefas opcionais na mesma transacao.
- `integration` chama as funcoes reais de checkout InfinitePay, envio de cobranca WhatsApp, criacao de login de colaborador, convite/acesso de cliente, links de briefing e estruturas Frame.io.
- Telegram privado: codigo aleatorio de dez minutos, hash no banco, uso unico e revogacao no app.
- Historico de execucoes e de cada ferramenta; IDs estaveis impedem repetir acoes na reentrega da mesma mensagem.

## Execucao

1. O app valida a sessao Supabase; o Telegram valida o segredo do webhook e resolve o remetente vinculado.
2. O backend verifica se o usuario continua gestor da empresa.
3. Uma execucao persistida reserva a mensagem. Ha no maximo uma execucao ativa por usuario/workspace.
4. O agente carrega configuracao e chave de IA pelo `user_id` do ator. Nao busca chave de outro usuario.
5. O modelo usa ferramentas nativas: descobre catalogo/schema, consulta IDs e solicita operacoes estruturadas.
6. SQL executa as mutacoes como `authenticated`, com as claims do ator. RLS, constraints e triggers continuam aplicados. Workspace e referencias sao verificados explicitamente.
7. Os resultados sao persistidos e apresentados ao modelo antes da resposta final.
8. A resposta e gravada antes da entrega Telegram. Se a entrega falhar, a reentrega consulta o resultado salvo sem repetir as mutacoes.

Nao existe transacao distribuida de uma conversa inteira. Se uma chamada falhar com resultado desconhecido, o agente interrompe a execucao. O historico indica as operacoes que ja podem ter sido aplicadas. Execucoes interrompidas nao sao automaticamente retomadas com novas escritas.

## Delegacao de integracoes

`business_ai_prepare_integration` autoriza uma funcao cadastrada, verifica que o alvo pertence ao workspace e reserva a chamada na auditoria. O ticket aleatorio fica armazenado apenas como hash, vinculado a funcao, hash exato do corpo, ator, empresa e execucao. Expira em sessenta segundos e so pode ser consumido uma vez por `service_role`.

As funcoes adaptadas usam `functionUser` ou `delegatedIdentity`. Requisicoes comuns continuam validando seu JWT. Ticket invalido nao cai na autenticacao comum. Senhas geradas e credenciais externas sao removidas dos resultados enviados ao modelo e do historico de acoes.

## Matriz de cobertura

Esta implementacao nao comprova 100% de todas as funcoes do produto em producao. Integra os recursos e fluxos acima; a matriz distingue cadastro de execucao externa.

| Fluxo | Cobertura |
| --- | --- |
| Registros empresariais | Catalogo SQL com schemas, escopo e operacoes persistidas |
| Pagar conta a pagar | Update para pago, mantendo trigger existente de caixa |
| Baixa manual de cobranca | Workflow transacional com caixa/rateio |
| Checkout e envio de cobranca | Funcoes reais InfinitePay/WhatsApp, dependentes das credenciais atuais |
| Acesso de colaborador e cliente | Criacao de novas contas pelas funcoes existentes; redefinicao de senha de conta existente exige o fluxo do titular |
| Planejamento em texto | Agente monta plano; importacao usa schema/RPC existente |
| Pastas Frame.io | Funcao real; OAuth precisa estar conectado previamente |
| Conectar contas/OAuth | Login do titular continua necessario |
| Arquivos, PDF, audio e video do Telegram | Nao implementados neste canal de texto |
| Exportar dashboards/PDF da UI | Nao implementado como ferramenta do servidor |
| Transferencias/pagamentos bancarios | O agente registra baixa; nao movimenta dinheiro |
| Super-admin e financas pessoais | Fora do escopo empresarial |
| WhatsApp como entrada deste executor | Ainda nao conectado; envio existente foi reutilizado |

O modelo e instruido a informar capacidades indisponiveis. A autonomia elimina confirmacoes manuais das ferramentas cadastradas; preserva autorizacao, ambiguidade de dados, restricoes do banco e exigencias de login dos provedores.

## Ativacao

Publicacao autorizada e realizada em 2026-12-02 (America/Sao_Paulo), release `13b739c`: as duas migracoes e as nove funcoes estao publicadas; frontend em https://taskvisiovs.vercel.app, com sucesso de producao confirmado pelo GitHub/Vercel. Rotas sem autenticacao retornam 401. O webhook do Telegram esta ativo em producao com @taskvisiovsbot e o canal esta conectado e funcionando, confirmado pelo usuario em 2026-12-03; nenhum comando de teste foi enviado durante a verificacao local.

Procedimento de ativacao (itens 1, 2 e publicacao do frontend ja realizados nesta release):

1. Aplicar as migracoes `20261203003647_business_ai_autonomy.sql` e `20261203005145_business_ai_function_tickets.sql` pelo processo habitual.
2. Publicar `business-ai` e republicar: `create-client-charge`, `send-charge-now`, `create-collaborator`, `invite-client-user`, `generate-client-portal-link`, `generate-briefing-magic-link`, `generate-video-briefing-magic-link`, `frameio-create-structure`.
3. Configurar `TELEGRAM_BOT_TOKEN`, `TELEGRAM_WEBHOOK_SECRET` e `TELEGRAM_BOT_USERNAME` nos segredos do Supabase. O token vem do BotFather. Nunca colocar valores em `VITE_*`, Git ou chat.
4. Registrar via Bot API `setWebhook` a URL `https://<projeto>.supabase.co/functions/v1/business-ai/telegram`, com `secret_token` igual ao segredo do servidor e `allowed_updates: ["message"]`. `max_connections: 1` reduz concorrencia de entrega, mas nao substitui a trava.
5. Publicar o frontend. Em Agentes de IA, gerar o vinculo e abrir o bot pelo link `/start`. Somente mensagens privadas do remetente vinculado executam comandos.
6. Validar consulta e criacao simples e conferir auditoria. Homologar cada integracao externa com dados apropriados. Testes locais nao fazem cobrancas ou chamadas reais de provedores.

## Variaveis e privacidade

O runtime usa `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, os tres segredos Telegram e chaves por usuario em `ai_api_keys`. As integracoes preservam suas variaveis existentes. Endpoints adaptados validam autenticacao manualmente; `verify_jwt=false` nao os torna ferramentas anonimas.

O modelo recebe historico recente da mesma conta/empresa e resultados solicitados. Credenciais de bot, tickets, service-role e chaves de IA nao entram nas mensagens. Nao foi configurada retencao automatica de historico ou limpeza periodica de tickets expirados.

## Verificacao local

`npm.cmd test`, `npm.cmd run test:db`, `npm.cmd run build`, ESLint dos novos modulos e typecheck do adaptador. `node scripts/check-business-ai-types.mjs <checkout-base-separado>` compara diagnosticos com uma copia anterior a mudanca, que ja possui erros em modulos financeiros/tipos gerados. O script recusa comparar a pasta consigo mesma. Nenhum teste existente foi desabilitado.

Referencias: https://core.telegram.org/bots/api#setwebhook e https://supabase.com/docs/guides/functions/auth.

## Evidencias desta entrega

- Suite de aplicativo/dominio: 519 testes aprovados.
- PostgreSQL local: 98 testes aprovados, incluindo 16 cenarios desta funcionalidade.
- Build de producao e ESLint dos novos modulos aprovados.
- Adaptadores de backend: typecheck aprovado com o SDK Supabase instalado e declaracoes de runtime Deno.
- Frontend: 50 diagnosticos TypeScript anteriores na base e os mesmos 50 na implementacao; nenhum diagnostico introduzido no comparativo registrado.
- Sem publicacao, mudanca de banco remoto, cobranca real, mensagem externa ou configuracao de segredo realizada durante esses testes.
- A revisao independente encontrou uma referencia indireta entre empresas para gestores com dupla associacao. A verificacao do workspace do pai foi adicionada e o caso virou teste de regressao.
- Revisao independente final aprovada, com 14 criterios rastreados e seis verificacoes de regressao por alteracao controlada executadas em copia isolada.
