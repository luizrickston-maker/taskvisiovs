# Automation Connections Hub

## Problem Statement

A tela de automacoes concentra apenas formularios Frame.io. O usuario quer organizar conexoes MCP, com Canva primeiro, e preparar o espaco para diversas automacoes.

## Out of Scope

- Executar ferramentas de criacao/edicao Canva pelo agente ou criar fluxos Canva especificos; esta entrega conecta e descobre as ferramentas MCP.
- Transformar a integracao nativa Frame.io em MCP.
- Publicar remotamente sem autorizacao especifica para esta mudanca.

## Assumptions & Open Questions

| Assumption / decision | Chosen default | Rationale | Confirmed? |
| --- | --- | --- | --- |
| Entrega inicial | Central e conexao real Canva OAuth | Usuario respondeu Implementar a conexao com o Canva | y |
| Canva | MCP oficial, OAuth individual e credenciais de app no servidor | Documentacao oficial consultada em 2026-12-03 | n |
| Frame.io | Preservar conexao Adobe e duas acoes existentes | Integracao ja utilizada | y |

Open questions: none. App credentials and individual authorization remain required external activation steps; no secret will be requested in chat.

## User Stories

### P1: Encontrar conexoes e executar automacoes

**Acceptance Criteria**:

1. WHEN a workspace administrator opens Automacoes THEN the page SHALL show distinct Conexoes and Automacoes disponiveis sections, with Canva before Frame.io in the connection catalog. (HUB-01)
2. WHEN the administrator filters connections THEN the catalog SHALL support Todas, MCP and Integracoes nativas, and case/accent-insensitive search by name or description, combining search and type. (HUB-02)
3. IF no connections match THEN the catalog SHALL show Nenhuma conexao encontrada and a Limpar filtros action restoring all entries. (HUB-03)
4. WHEN Canva server credentials are missing THEN its catalog card SHALL be labeled MCP and Configuracao pendente, with a Configurar Canva action opening accessible setup instructions, the official endpoint https://api.canva.com/connect/v1/mcp, individual account authorization requirements, and the official guide, without reporting a connected state or collecting secrets. (HUB-04)
5. WHEN Frame.io is displayed THEN it SHALL remain identified as Integracao nativa and retain existing loading, disconnected, reconnect, failure and connected behavior independently of Canva. (HUB-05)
6. WHEN Frame.io is connected THEN the page SHALL retain both existing creation forms, project list, error messages and mutation payloads in the automations section; when disconnected or loading it SHALL hide execution forms. (HUB-06)
7. WHEN a non-admin opens the page THEN it SHALL show Sem acesso without connection setup or automation execution actions. (HUB-07)
8. WHEN the page is viewed on a narrow screen THEN the catalog SHALL use a single-column layout, wrapping controls and a scrollable dialog, with named search/filter controls and semantic headings. (HUB-08)

### P1: Conectar Canva de verdade

**Acceptance Criteria**:

1. WHEN an authenticated workspace admin starts Canva authorization THEN the server SHALL issue a ten-minute single-use state and S256 PKCE verifier bound to that user and workspace, discover official Canva OAuth metadata, and return the authorization URL without exposing verifier or client secret. (MCP-01)
2. IF authentication, admin membership, state ownership or expiry is invalid THEN the server SHALL refuse before token exchange; callback replay SHALL fail. (MCP-02)
3. WHEN a valid authorization code is received THEN the server SHALL exchange it using its client secret and verifier, initialize a Streamable HTTP MCP session and discover paginated tools before reporting connected; JSON and SSE responses SHALL be supported. (MCP-03)
4. WHEN tokens are persisted THEN the database SHALL restrict credential and pending OAuth tables to service_role, scope each connection to user/workspace/provider and prevent ordinary users from reading credentials. (MCP-04)
5. WHEN the user checks a connection THEN the server SHALL discover actual tools, refresh expired tokens using a bounded exclusive lease where a refresh token is available, and return only safe status/tool names; provider errors SHALL produce a readable failure without leaking tokens. (MCP-05)
6. WHEN the user disconnects THEN the system SHALL delete that user's local Canva credentials and pending authorizations without touching other users or workspaces, and the card SHALL display disconnected. (MCP-06)
7. WHEN credentials are not configured or a request fails THEN the UI SHALL show setup or retry instructions, never a false connected state; authorization completion SHALL validate browser state, preserve the initiating workspace and avoid duplicate completion under React StrictMode. (MCP-07)

## Execution Plan

Expanded after the user's clarification; see tasks.md. T1 catalog complete; T2 page integration complete. Implement the real OAuth/MCP connection next, then independent verification. No production mutation without publication authorization.

## Requirement Traceability

| Requirement ID | Story | Phase | Status |
| --- | --- | --- | --- |
| HUB-01 | Catalog and workflows | Execute | Implementing |
| HUB-02 | Search and type | Execute | Verified |
| HUB-03 | Empty results | Execute | Verified |
| HUB-04 | Canva setup | Execute | Verified |
| HUB-05 | Native integration | Execute | Implementing |
| HUB-06 | Existing workflows | Execute | Implementing |
| HUB-07 | Admin access | Execute | Implementing |
| HUB-08 | Responsive accessibility | Execute | Implementing |
| MCP-01 | OAuth initiation | Execute | Pending |
| MCP-02 | Authorization binding | Execute | Pending |
| MCP-03 | MCP discovery | Execute | Pending |
| MCP-04 | Credentials isolation | Execute | Pending |
| MCP-05 | Recheck and refresh | Execute | Pending |
| MCP-06 | Disconnect | Execute | Pending |
| MCP-07 | UI lifecycle | Execute | Pending |

## Sources

- https://www.canva.dev/docs/apps/mcp/access/
- https://www.canva.dev/docs/apps/quickstart/

## Verification log

Step 1 complete: catalog and Canva instructions, four behavior tests passed; targeted ESLint passed. Tests and assertions map only to the criteria listed below. HUB-01/05/08 retain page-level checks in step 2.

| Criterion | Evidence / asserted outcome |
| --- | --- |
| HUB-01/05 (catalog portion) | `src/components/automacoes/ConnectionsCatalog.test.tsx:13`: Canva first, MCP badge and native Frame.io controls |
| HUB-02 | `src/components/automacoes/ConnectionsCatalog.test.tsx:22`: MCP filter excludes Frame.io; accented uppercase search finds Canva; combined Frame.io search returns none until native selected |
| HUB-03 | `src/components/automacoes/ConnectionsCatalog.test.tsx:39`: clear restores two entries, empty input and Todas pressed |
| HUB-04/08 (dialog) | `src/components/automacoes/ConnectionsCatalog.test.tsx:50`: named dialog, official endpoint/guide, individual authorization, explicit inactive state, no credentials collected, closing preserves pending state |

Reverse mapping: each of the four tests maps to the same criterion row; no speculative assertions or existing test changes. Adequacy: catalog outcomes covered; page integration follows in step 2.

Step 2 complete: 121 automation/UI/hook tests passed, production build and targeted lint passed. Existing assertions unchanged. New page tests assert region separation and execution controls (HUB-01/06), independent Canva setup while Frame.io loads (HUB-05), and non-admin denial (HUB-07). Local Edge/CDP checks show 390px single-column catalog with scrollWidth 390, named mobile dialog from x=16 to x=374, height 628px, overflow auto; filtering MCP leaves existing workflows available. Desktop and mobile screenshots inspected. React checklist: hooks unconditional, state derived during render, named controls and dialog, module-level registry; no new dependencies or effects.
