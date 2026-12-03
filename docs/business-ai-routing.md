# Rotacao de modelos e pendencias do dia

## Diagnostico de producao em 2026-12-03

O Telegram e o chat PJ usam business-ai. Esse executor ignorava routing_enabled e os tres modelos/chaves de nivel. O agente operador taskvision estava ativo, mas nao era padrao. Sem padrao, o servidor usava a chave ativa mais recente e um modelo de sistema.

A execucao 6f0be12d-9280-458f-b970-e83318bbb4fa registrou exatamente operation=list, resource=pendencias, filters.data=2026-12-03, com Forbidden resource. Esse recurso e campo nao existem no catalogo; a recusa do banco foi correta. A correcao fornece o catalogo real ao modelo e consulta pendencias por uma operacao dedicada antes de gerar a resposta.

## Selecao dos modelos

| Pedido | Nivel | Modelo aprovado pelo usuario | Limite de saida por chamada |
| --- | --- | --- | --- |
| Saudacao isolada, agradecimento | Simples | gpt-4.1-nano | 768 tokens |
| Consulta ou operacao direta | Intermediario | gpt-4o-mini | 2048 tokens |
| Analise, planejamento, comparacao, multiplas etapas | Complexo | gpt-5-mini | 4096 tokens |

A classificacao usa regras locais de intencao e contexto. Nao faz uma chamada paga para escolher o modelo. Uma saudacao no inicio de um pedido complexo nao o torna simples. Continuacoes e confirmacoes contextuais preservam o nivel anterior e o acesso as ferramentas. Saudacoes isoladas omitem ferramentas, catalogo e historico empresarial, reduzindo entrada desnecessaria.

A chave especifica do nivel tem prioridade quando configurada. Sem ela, utiliza a chave principal do agente; sem principal, a mais recente ativa da conta. Chave explicitamente selecionada que esteja inativa ou fora da conta nao cai silenciosamente em outra chave. Provedor e modelo precisam combinar; OpenRouter pode usar prefixos de outros provedores. O mesmo resolver atende agente explicito no chat e padrao no Telegram. Rotacao desligada continua usando o modelo principal.

O usuario autorizou usar operador taskvision como padrao e substituir somente o nivel simples o1-preview por gpt-4.1-nano. Os outros dois modelos e as chaves selecionadas devem ser preservados. Essas alteracoes de cadastro precisam ocorrer junto da ativacao do executor corrigido: o modelo principal antigo do agente e de outro provedor e era ignorado pela configuracao rotativa.

## Custos e evidencia

Cada requisicao real ao provedor grava model_trace no registro da execucao: agente, provedor, modelo normalizado, nivel, motivo, limite, numero da chamada, status e tokens de entrada/saida/total retornados. Falha HTTP ou ausencia de metrica fica como desconhecido, nao zero. Limite de saida atingido mantem os tokens retornados e registra falha. Nao persiste a chave.

O historico na tela Agentes de IA mostra os modelos e tokens efetivamente usados. Registros antigos sem telemetria mostram Modelo nao registrado nesta execucao. Tokens nao sao conversao automatica para valor cobrado; cache, tabela do provedor e faturamento continuam relevantes. Os limites sao por chamada; a execucao tambem e limitada pelo numero de rodadas/ferramentas e pelo prazo de 80 segundos. Nao ha teto monetario mensal nesta correcao.

## Pendencias de hoje

daily_pending recebe somente a operacao, sem resource, data ou filtros inventados. O banco determina a data em America/Sao_Paulo e consulta:

- Tarefas de projeto e projetos empresariais com prazo hoje ou anterior e ainda nao concluidos.
- Editorial nao publicado com vencimento local hoje ou anterior.
- Contas a pagar pendentes/vencidas, sem pagas ou canceladas.
- Agenda do proprio gestor hoje, sem blocos concluidos.

O escopo explicito de workspace e a RLS de authenticated continuam aplicados. Projetos pessoais, outras empresas e referencias indiretas a projetos pessoais/estrangeiros sao excluidos. A agenda e do ator, conforme sua RLS existente. Tarefas/projetos sem prazo sao contados separadamente. O retorno inclui ate 100 registros ordenados pelo vencimento mais antigo, totais completos por fonte e flag de truncamento.

A consulta usa o executor/auditoria existente com identidade do ator, verificacao de gestor, execucao ativa e idempotencia. Repetir o mesmo call_id devolve o mesmo resultado auditado; comando conflitante e recusado. A consulta nao altera dados empresariais. A falha original nao e reexecutada automaticamente.

## Verificacao e ativacao

Verificacao local: 598 testes de aplicativo/dominio, 112 testes PostgreSQL, build, lint direcionado e typecheck estrito do adaptador passaram. O frontend tem 50 diagnosticos anteriores e os mesmos 50 na comparacao; nenhum introduzido. Interface demonstrativa conferida em desktop e celular 390px. A revisao independente terminou em PASS nos 11 criterios, com evidencia file:line, tres rodadas de correcao e nove mutacoes de comportamento mortas; o relatorio esta em .specs/features/business-ai-routing/validation.md.

Publicacao realizada em 2026-12-03 (America/Sao_Paulo) no commit f9278bc, depois de confirmacao explicita do usuario. A migracao 20261203133929_business_ai_routing_and_daily_pending.sql foi aplicada ao projeto gvjvwirlgzrmmeekpyzh — era a unica pendente — e a leitura de volta confirma a coluna model_trace e as funcoes business_ai_daily_pending, business_ai_delegate e business_ai_catalog. A funcao business-ai foi republicada com os sete arquivos de origem. O Vercel reportou Deployment has completed em f9278bc; o site responde 200 e a funcao responde 401 para chamada sem autenticacao.

Configuracao do agente aplicada no mesmo processo: operador taskvision (c5b733c8-3846-4865-a593-02141d1392ac) passou a is_default=true e model_name_simple='openai/gpt-4.1-nano', preservando openai/gpt-4o-mini, openai/gpt-5-mini, routing_enabled=true, o prompt do sistema e a chave OpenAI ativa 19e69b79-7a5e-4064-b5e6-efe9d334145a. Antes disso o ator do Telegram nao tinha nenhum agente padrao, por isso o executor caia num modelo de sistema sem prompt e inventava recursos. Depois da atualizacao ele tem exatamente um agente padrao ativo. O webhook ja estava ativo em producao com @taskvisiovsbot; nao precisou de novo token ou vinculo.

Nao foram consumidos tokens reais OpenAI nem enviados comandos/mensagens Telegram nos testes locais, e nenhum comando foi enviado depois da publicacao. A disponibilidade do modelo na conta, a qualidade da resposta e o nivel selecionado em cada pedido ainda precisam ser confirmados por uma consulta real feita pelo usuario. As evidencias de teste nao equivalem a uma promessa de economia medida.

Fontes verificadas em 2026-12-03: [o1-preview desativado](https://developers.openai.com/api/docs/models/o1-preview), [GPT-4.1 nano](https://developers.openai.com/api/docs/models/gpt-4.1-nano), [GPT-5 mini](https://developers.openai.com/api/docs/models/gpt-5-mini). GPT-5 mini consta como deprecated; foi mantido conforme a selecao aprovada, sem afirmar sua disponibilidade em todas as contas.
