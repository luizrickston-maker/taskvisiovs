# Central de automacoes e Canva MCP

A tela `/pj/automacoes` separa um catalogo de conexoes das acoes executaveis. Canva e a primeira conexao MCP; Frame.io permanece uma integracao nativa Adobe, com seus dois fluxos existentes. Busca e filtros por tipo afetam apenas o catalogo. Os formularios Frame.io continuam disponiveis quando a conexao esta ativa.

## Conexao Canva

Cada gestor conecta sua propria conta Canva, vinculada ao usuario Supabase e ao workspace. Conectar nao compartilha a conta com outros gestores. O fluxo implementa OAuth Authorization Code com PKCE S256, state aleatorio de dez minutos, hash no banco e consumo unico. O navegador guarda apenas state, identidade e workspace de origem; verifier, segredo do app e tokens ficam no servidor.

O servidor descobre os metadados oficiais do recurso MCP, valida os endpoints e usa `https://api.canva.com/connect/v1/mcp`. Depois da troca de codigo, inicializa a sessao MCP e consulta `tools/list`, com suporte a JSON/SSE e paginacao limitada. So retorna conectado depois da descoberta real. A verificacao renova tokens proximos do vencimento quando ha refresh token e usa lease/revision para evitar sobrescritas concorrentes. Tokens rotacionados sao preservados mesmo quando a consulta MCP subsequente falha.

As tabelas `mcp_connections` e `mcp_oauth_pending` possuem RLS sem politicas de cliente e permissoes somente para service_role. A funcao Edge valida `getUser` e a associacao administrativa atual antes de consultar dados. As RPCs privadas sao invoker, acessiveis somente por service_role. O estado pendente funciona como barreira transacional para impedir que um callback em andamento recrie uma conexao removida. Revogacao administrativa e conferida novamente antes da persistencia final.

## Ativar no ambiente publicado

Publicada em 2026-12-03 (America/Sao_Paulo), apos autorizacao do usuario. A migracao, a funcao `mcp-connections` e o frontend estao em producao. Vercel confirmou sucesso de Production para o codigo `42d10f1`, deployment `6XvqhtbHLM236V14s4bqjawHThR9`. O site e a rota de retorno respondem 200; os assets publicos incluem o catalogo, o Canva e seu callback. A API recusa requisicoes sem autenticacao com 401.

A URL de retorno ja esta configurada no servidor. A consulta somente de leitura aos nomes dos segredos confirmou que `CANVA_MCP_CLIENT_ID` e `CANVA_MCP_CLIENT_SECRET` ainda estao ausentes. A conexao da conta Canva permanece pendente desses dados e da autorizacao do titular.

1. No [portal de desenvolvedores Canva](https://www.canva.com/developers/apps), criar um app e habilitar **Canva MCP** em Outside Canva. O dono do app executa essa autorizacao/configuracao.
2. Registrar a URL de retorno exata: `https://taskvisiovs.vercel.app/auth/canva/callback`.
3. Nos segredos do Supabase, configurar `CANVA_MCP_CLIENT_ID` e `CANVA_MCP_CLIENT_SECRET`. `CANVA_MCP_REDIRECT_URI` ja foi configurada com a URL acima. Nunca usar `VITE_*`, Git ou chat para o segredo.
4. Ja realizado: aplicar `20261203110533_mcp_canva_connections.sql`, publicar a funcao `mcp-connections` e o frontend. `verify_jwt=false` usa validacao manual de JWT e de workspace no handler, nao acesso anonimo.
5. Abrir Automações, clicar **Conectar Canva**, autorizar a conta no Canva e retornar ao app. Verificar o status e as ferramentas descobertas. Testar **Verificar conexao** e **Desconectar Canva** com a conta apropriada.

Nao foram usadas credenciais reais do Canva nem realizadas chamadas de criacao/edicao durante a verificacao. A autorizacao real e a homologacao da conta no ambiente publicado permanecem pendentes das credenciais.

## Estados e limites

- Sem credenciais do app: Configuracao pendente e instrucoes de configuracao.
- Sem conta autorizada: Conectar Canva.
- Token expirado ou revogado: Reconectar; Verificar tenta renovacao quando disponivel.
- Falha na verificacao: mensagem e tentativa novamente, sem fingir sucesso.
- Conectado: quantidade/lista de ferramentas, verificacao e desconexao.
- Desconectar remove tokens e autorizacoes pendentes no TaskVision. A concessao OAuth no Canva pode ser revogada pelo titular nas configuracoes do Canva; o app nao revoga outras conexoes do titular.

Esta entrega conecta e descobre ferramentas. Nao executa `tools/call`, nao adiciona ferramentas Canva ao agente empresarial e nao cria fluxos especificos de designs. Novas automacoes usarao o catalogo e a conexao como base. Frame.io nao foi convertido em MCP.

## Verificacao

561 testes de app/dominio e 106 testes PostgreSQL passaram; build, lint dos modulos alterados e typecheck do adaptador passaram. Frontend: 50 erros preexistentes na base e os mesmos 50 nesta mudanca, sem novos diagnosticos. Previa isolada com dados demonstrativos foi conferida em desktop e celular de 390px; nao executa integracoes reais. A revisao independente aprovou 15 criterios e detectou sete alteracoes de comportamento em copia isolada, conforme `.specs/features/automation-connections-hub/validation.md`.

Fontes oficiais: [acesso e permissoes](https://www.canva.dev/docs/apps/mcp/access/), [configuracao](https://www.canva.dev/docs/apps/quickstart/) e [transporte MCP](https://modelcontextprotocol.io/specification/2025-06-18/basic/transports).
