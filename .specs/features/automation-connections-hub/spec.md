# Automation Connections Hub

## Problem Statement

A tela de automacoes concentra apenas formularios Frame.io. O usuario quer organizar conexoes MCP, com Canva primeiro, e preparar o espaco para diversas automacoes.

## Out of Scope

- Implementar OAuth Canva, guardar tokens ou executar ferramentas Canva nesta reorganizacao visual.
- Transformar a integracao nativa Frame.io em MCP.
- Publicar remotamente sem autorizacao especifica para esta mudanca.

## Assumptions & Open Questions

| Assumption / decision | Chosen default | Rationale | Confirmed? |
| --- | --- | --- | --- |
| Entrega inicial | Central de conexoes e automacoes; Canva com configuracao pendente | Pedido principal de organizacao; esclarecimento opcional enviado | n |
| Canva | MCP oficial, OAuth individual e credenciais de app no servidor | Documentacao oficial consultada em 2026-12-03 | n |
| Frame.io | Preservar conexao Adobe e duas acoes existentes | Integracao ja utilizada | y |

Open questions: none blocking the layout; actual Canva authorization is a separate implementation if requested in the pending clarification.

## User Stories

### P1: Encontrar conexoes e executar automacoes

**Acceptance Criteria**:

1. WHEN a workspace administrator opens Automacoes THEN the page SHALL show distinct Conexoes and Automacoes disponiveis sections, with Canva before Frame.io in the connection catalog. (HUB-01)
2. WHEN the administrator filters connections THEN the catalog SHALL support Todas, MCP and Integracoes nativas, and case/accent-insensitive search by name or description, combining search and type. (HUB-02)
3. IF no connections match THEN the catalog SHALL show Nenhuma conexao encontrada and a Limpar filtros action restoring all entries. (HUB-03)
4. WHEN Canva is displayed THEN it SHALL be labeled MCP and Configuracao pendente, with a Configurar Canva action opening accessible setup instructions, the official endpoint https://api.canva.com/connect/v1/mcp, individual account authorization requirements, and the official guide, without reporting a connected state or collecting secrets. (HUB-04)
5. WHEN Frame.io is displayed THEN it SHALL remain identified as Integracao nativa and retain existing loading, disconnected, reconnect, failure and connected behavior independently of Canva. (HUB-05)
6. WHEN Frame.io is connected THEN the page SHALL retain both existing creation forms, project list, error messages and mutation payloads in the automations section; when disconnected or loading it SHALL hide execution forms. (HUB-06)
7. WHEN a non-admin opens the page THEN it SHALL show Sem acesso without connection setup or automation execution actions. (HUB-07)
8. WHEN the page is viewed on a narrow screen THEN the catalog SHALL use a single-column layout, wrapping controls and a scrollable dialog, with named search/filter controls and semantic headings. (HUB-08)

## Execution Plan

1. Connection catalog and Canva setup dialog: `src/components/automacoes/ConnectionsCatalog.tsx` and its behavior tests. Gate: targeted Vitest and ESLint. Commit: `feat(automations): add searchable connection catalog with Canva MCP setup`.
2. Page integration: `src/pages/PJ/AutomacoesPage.tsx` and additive page tests. Gate: all automation UI tests, build and targeted lint. Commit: `feat(automations): separate connections from execution workflows`.
3. Independent verification and project handoff. No backend or production mutation.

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
