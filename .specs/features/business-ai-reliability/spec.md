# Business AI execution reliability

## Problem Statement

Three production failures were found by the manager while testing the Telegram secretary on 2026-12-04.

Run `151fa2ba` asked for a task assigned to a colleague. The model wrote the display name into a UUID column and PostgreSQL answered with a raw `invalid input syntax for type uuid: "Mateus"`. The model then recovered, listed the team and created the task — but the run was still reported as failed and the raw driver message was shown to the manager.

Runs `48b08511`, `77d17cb4`, `fa7efd6e`, `cad6fc7b`, `c1662f5b`, `b60d13c2` and `0abd500a` tried to cancel a charge. The model located the record with one `list`, then stopped calling the tool and emitted a text token it invented — `[REQUEST_DELETE: type=client_charge, id=..., name=...]` — asking for confirmation on every turn. Across seven turns it never issued `delete`, even after the manager answered "Cancele", "Yes" and "Sim".

The manager also reported that creating a charge for a named client first drew a refusal for missing data, and only resolved after explicitly asking for the client list.

## Out of Scope

- Changing which model is configured, or the tier budgets already published in `business-ai-routing`.
- Automatic name-to-id resolution inside the database; the executor stays the authority on identifiers and the model still looks ids up with `list`.
- Soft delete, undo or a confirmation workflow for destructive operations. Destructive operations execute when the manager asks for them.
- Any change to routing classification, the cash summary or history depth.

## Assumptions & Open Questions

| Decision | Chosen default | Rationale | Confirmed? |
| --- | --- | --- | --- |
| Non-UUID value in a UUID column | Refused by the executor with a message naming the column and the resource to look the id up from | A raw driver cast error leaks implementation detail and gives the model nothing to correct | y |
| Destructive operations | Executed through the tool in the same turn, no invented confirmation protocol | The existing rule already forbids text tokens and was ignored; it needs to be explicit and testable | y |
| Missing identifier | Look it up with `list` before answering that data is absent | The manager supplies a name; the model supplies the id | y |
| Run status after a recovered failure | Failed only when nothing succeeded after the last failure | Each tool call is transactional, so a refused call applied nothing; the manager saw "failed" for a task that existed | y |

Open questions: none. Live behaviour after publication remains external verification, not a local-test claim.

## User Stories

### P1: Failures are actionable, not raw

**Acceptance Criteria**:

1. WHEN a write carries a value that is not a UUID in a column of type uuid THEN the executor SHALL refuse it with a message naming the column and the resource the id must come from, and SHALL never surface a raw database cast error to the manager. (REL-01)
2. WHEN a refusal names an identifier THEN the model SHALL be able to correct itself in the next round using `list` on the named resource. (REL-02)

### P1: Destructive work actually happens

**Acceptance Criteria**:

3. WHEN the manager asks to cancel, delete or exclude a record THEN the executor SHALL run the tool in that same turn, and the system prompt SHALL state that textual protocols such as `[REQUEST_DELETE: ...]` are forbidden and that every operation passes through the tool. (REL-03)
4. WHEN the manager confirms a pending destructive request THEN the executor SHALL execute it rather than ask again. (REL-04)

### P1: Missing data is looked up, not reported

**Acceptance Criteria**:

5. WHEN a request names a client, a collaborator or another record that the tool needs an id for THEN the system prompt SHALL require resolving the id with `list` before answering that the data is missing, and SHALL forbid replying that a value is unavailable when it can be queried. (REL-05)

### P1: Status tells the truth

**Acceptance Criteria**:

6. WHEN a run's operations ultimately produced their result after an earlier refusal THEN the answer SHALL present the successful outcome and the run SHALL NOT be reported as failed, while the refused attempt stays visible in the action history. (REL-06)
7. WHEN a run ends with no successful result after its last failure, or cannot produce an answer, THEN it SHALL be reported as failed. (REL-07)
8. WHEN any of the above lands THEN existing routing, cash, history, daily-pending and configuration behaviour SHALL keep passing with no assertion weakened or removed. (REL-08)

## Requirement Traceability

| Requirement ID | Story | Phase | Status |
| --- | --- | --- | --- |
| REL-01 | Failures are actionable, not raw | Execute | Verified |
| REL-02 | Failures are actionable, not raw | Execute | Verified |
| REL-03 | Destructive work actually happens | Execute | Implementing |
| REL-04 | Destructive work actually happens | Execute | Implementing |
| REL-05 | Missing data is looked up, not reported | Execute | Implementing |
| REL-06 | Status tells the truth | Execute | Verified |
| REL-07 | Status tells the truth | Execute | Verified |
| REL-08 | Status tells the truth | Execute | Verified |
