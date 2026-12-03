# Business AI Autonomy Specification

## Problem Statement

O chat PJ executa poucos comandos textuais no navegador. O gestor quer operar o sistema empresarial pelo Telegram mesmo com o app fechado, com autonomia para as acoes autorizadas pela sua conta.

## Goals

- Operacao empresarial no servidor, com ferramentas estruturadas e resultado verificavel.
- Mesmo executor para chat PJ e Telegram, com isolamento de workspace e auditoria.
- Vinculacao do Telegram pelo usuario autenticado e revogacao no app.

## Out of Scope

| Feature | Reason |
| --- | --- |
| Alterar dados pessoais, credenciais e administracao global | O pedido e o sistema empresarial; segredos nao sao ferramentas do modelo. |
| Publicacao remota automatica | O pedido autoriza desenvolvimento; deploy e configuracao serao apresentados concretamente ao final. |
| Interpretar audio ou anexos do Telegram | O canal inicial recebe comandos de texto; arquivos exigem fluxo proprio de ingestao. |

## Assumptions & Open Questions

| Assumption / decision | Chosen default | Rationale | Confirmed? |
| --- | --- | --- | --- |
| Canal inicial | Telegram | Escolha do usuario | y |
| Autonomia | Operacoes de escrita sem dialogo de confirmacao | Pedido explicito de autonomia total | y |
| Identidade | Apenas conversa privada vinculada a gestor ativo | Identifica corretamente ator e empresa | n |
| Operacoes da plataforma | Manter RLS, constraints e regras de negocio | Autonomia nao significa conceder acesso a outra empresa | n |
| Credenciais externas | Segredos somente no servidor | Padrao AD-009 do projeto | n |

Open questions: none; defaults above cover remaining choices. The capability inventory will name unsupported external workflows rather than report false completion.

## User Stories

### P1: Operacao empresarial pelo servidor

**Acceptance Criteria**:

1. WHEN an authenticated manager requests a business operation THEN the system SHALL expose a discoverable resource catalog with schemas and execute allowed list/create/update/delete operations without frontend action tokens. (AUTO-01)
2. IF a resource, field or cross-workspace reference is forbidden THEN the system SHALL refuse it before persisting a mutation. (AUTO-02)
3. WHEN a tool call is retried within the same run THEN the system SHALL return the recorded result without repeating its mutation. (AUTO-03)
4. WHEN the provider requests tools THEN the system SHALL execute bounded tool rounds and provide actual tool results before generating a final answer. (AUTO-04)
5. IF a provider or tool fails THEN the system SHALL record failure and return a failure result instead of claiming success. (AUTO-05)
6. WHEN an external business integration is requested THEN the system SHALL authorize a single-use ticket bound to its function, body and workspace before invoking the existing function. (AUTO-06)
7. WHEN a manual charge settlement is requested THEN the system SHALL persist payment, cash entry and allocation in one transaction without duplicating a previously paid charge. (AUTO-07)

### P1: Telegram

**Acceptance Criteria**:

1. WHEN a manager creates a pairing code THEN the system SHALL issue an expiring single-use code stored only as a hash. (TG-01)
2. IF a Telegram webhook has an invalid secret or a non-private sender THEN the system SHALL perform no business action. (TG-02)
3. WHEN a linked sender sends a text command THEN the system SHALL resolve the stored actor/workspace and execute through the same agent as the app. (TG-03)
4. WHEN a Telegram update is redelivered THEN the system SHALL reuse its persisted run and never repeat its completed actions. (TG-04)
5. WHEN the manager revokes the channel or loses admin membership THEN the system SHALL refuse subsequent commands from that link. (TG-05)

### P1: App e rastreabilidade

**Acceptance Criteria**:

1. WHEN the business chat submits a message THEN the system SHALL use the server executor and refrain from replaying legacy action tokens. (UI-01)
2. WHEN the manager opens channel settings THEN the system SHALL display connection state, pairing and revocation controls and recent execution results without revealing bot or provider secrets. (UI-02)

## Edge Cases

- IF the tool budget is exhausted THEN the system SHALL return a limit result without initiating more actions.
- IF a channel request is already running THEN the system SHALL refuse concurrent execution rather than replay unknown effects.
- IF a name is ambiguous THEN the system SHALL query identifiers or ask the user rather than choose an arbitrary record.

## Requirement Traceability

| Requirement ID | Story | Phase | Status |
| --- | --- | --- | --- |
| AUTO-01 | Server operations | Execute | Implementing |
| AUTO-02 | Authorization | Execute | Implementing |
| AUTO-03 | Idempotency | Execute | Implementing |
| AUTO-04 | Tool loop | Execute | Implementing |
| AUTO-05 | Failure reporting | Execute | Implementing |
| AUTO-06 | External integrations | Execute | Implementing |
| AUTO-07 | Atomic financial workflows | Execute | Implementing |
| TG-01 | Pairing | Execute | Implementing |
| TG-02 | Webhook verification | Execute | Implementing |
| TG-03 | Shared executor | Execute | Implementing |
| TG-04 | Deduplication | Execute | Implementing |
| TG-05 | Revocation | Execute | Implementing |
| UI-01 | Business chat | Execute | Implementing |
| UI-02 | Settings | Execute | Implementing |

## Success Criteria

Local tests demonstrate scoped mutations, deduplication, provider tool execution, private sender verification and app integration. Production activation requires the generated migration, deployed function and server-side Telegram secrets.
