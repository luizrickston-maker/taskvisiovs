# LESSONS - auto-maintained by scripts/lessons.py

> Machine-owned. Do NOT hand-edit. Changes are overwritten on the next `lessons.py` write.
> Canonical state lives in `.specs/lessons.json`. Edit lessons only via the script.
> promote_threshold=2 distinct features · window_days=45 · quarantine_threshold=2

## Confirmed (load these at Specify/Design)

Corroborated across multiple features. Safe to apply as guidance.

_none_

## Candidates (under observation - do NOT load as guidance yet)

Seen once or not yet corroborated. Tracked, not trusted.

### L-001 - Assert a derived conflict flag where it is rendered in each named view, not only in the mapper that computes it
- signal: `ac_gap` · recurrence: 1 feature(s) · scope: `agenda` · harmful: 0
- features: collaborator-agenda
- evidence: AVAIL-10 (agenda)
- last seen: 2026-10-20T20:54:54Z

### L-002 - When the spec scopes conflict detection to one entity, assert that two overlapping creations of the other entity both persist
- signal: `ac_gap` · recurrence: 1 feature(s) · scope: `db` · harmful: 0
- features: collaborator-agenda
- evidence: MGR-06 (db)
- last seen: 2026-10-20T20:54:54Z

### L-003 - Every requirement left Pending in the spec traceability table needs a task, or the spec must move it out of scope before Execute ends
- signal: `ac_gap` · recurrence: 1 feature(s) · scope: `spec` · harmful: 0
- features: collaborator-agenda
- evidence: ACK-01 (spec)
- last seen: 2026-10-20T20:54:54Z

### L-004 - A deep-link route guard must carry the intended location through /auth instead of dropping it
- signal: `ac_gap` · recurrence: 1 feature(s) · scope: `routes` · harmful: 0
- features: collaborator-agenda
- evidence: src/components/auth/CollaboratorRoute.tsx:27 (routes)
- last seen: 2026-10-20T20:54:55Z

### L-005 - Assert timeout and duration constants by value; injecting the duration into the call bypasses the production default
- signal: `surviving_mutant` · recurrence: 1 feature(s) · scope: `edge-functions` · harmful: 0
- features: collaborator-agenda
- evidence: M5 supabase/functions/_shared/notify-appointment.ts:13 (edge-functions)
- last seen: 2026-10-20T20:55:23Z

### L-006 - Mutate page-level wiring in the discrimination sensor, not only shared modules, to prove page tests discriminate
- signal: `surviving_mutant` · recurrence: 1 feature(s) · scope: `agenda` · harmful: 0
- features: collaborator-agenda
- evidence: M8 src/pages/PJ/AgendaPage.tsx:124; M9 src/pages/colaborador/ColaboratorAgendaPage.tsx:63 (agenda)
- last seen: 2026-10-20T20:55:23Z

### L-007 - Probe a scope-limited SQL function with a widening fault, or its scoping rule has no test at all
- signal: `surviving_mutant` · recurrence: 1 feature(s) · scope: `db` · harmful: 0
- features: collaborator-agenda
- evidence: M11 supabase/migrations/20261019120100_collaborator_agenda_behavior.sql:46 (db)
- last seen: 2026-10-20T20:55:23Z

### L-008 - Say in the spec which values fill each placeholder in a named error message
- signal: `spec_precision_gap` · recurrence: 1 feature(s) · scope: `spec` · harmful: 0
- features: collaborator-agenda
- evidence: MGR-04 (spec)
- last seen: 2026-10-20T20:55:48Z

### L-009 - Give every rejection criterion an exact message string in the spec, never leave it to the implementation
- signal: `spec_precision_gap` · recurrence: 1 feature(s) · scope: `spec` · harmful: 0
- features: collaborator-agenda
- evidence: COLAB-05 (spec)
- last seen: 2026-10-20T20:55:48Z

### L-010 - Write a SPEC_DEVIATION marker against the design's current text, or re-point it after the design is corrected
- signal: `spec_deviation` · recurrence: 1 feature(s) · scope: `db` · harmful: 0
- features: collaborator-agenda
- evidence: supabase/migrations/20261019120000_collaborator_agenda_schema.sql:79 (db)
- last seen: 2026-10-20T20:55:48Z

### L-011 - A digits-only field rule must be enforced at entry with the spec's exact message, not by silently stripping characters
- signal: `ac_gap` · recurrence: 1 feature(s) · scope: `forms` · harmful: 0
- features: collaborator-agenda
- evidence: spec.md:218 (forms)
- last seen: 2026-10-20T20:55:48Z

### L-012 - Assert the denial side of every new RLS policy with a test that attempts the excluded actor's operation and proves the row is untouched
- signal: `surviving_mutant` · recurrence: 1 feature(s) · scope: `db` · harmful: 0
- features: collaborator-agenda
- evidence: M6 supabase/migrations/20261019120000_collaborator_agenda_schema.sql:107 (db)
- last seen: 2026-10-20T22:53:10Z

### L-013 - Recount design.md object counts from the tree after the last migration lands, not from the state the numbers were written against
- signal: `ac_gap` · recurrence: 1 feature(s) · scope: `spec` · harmful: 0
- features: collaborator-agenda
- evidence: .specs/features/collaborator-agenda/design.md:71 (spec)
- last seen: 2026-10-20T22:53:38Z

### L-014 - Give every requirement id used in a test name an entry in spec.md's traceability table before writing the test, or the evidence has nothing to trace to
- signal: `ac_gap` · recurrence: 1 feature(s) · scope: `spec` · harmful: 0
- features: collaborator-agenda
- evidence: spec.md:231-285 / AVAIL-12 (spec)
- last seen: 2026-10-21T01:32:58Z

### L-015 - Update the traceability table and Coverage line in the same change that completes the work, not in a later fix round, or they go stale and stay stale
- signal: `ac_gap` · recurrence: 1 feature(s) · scope: `spec` · harmful: 0
- features: collaborator-agenda
- evidence: spec.md:285 coverage line (0 mapped, 53 unmapped; tasks.md names 49) (spec)
- last seen: 2026-10-21T01:32:58Z

### L-016 - Enforce one rule in one layer, or reuse a single shared literal across layers so a user never sees two different messages for the same refusal
- signal: `spec_precision_gap` · recurrence: 1 feature(s) · scope: `repo-layer` · harmful: 0
- features: collaborator-agenda
- evidence: COLAB-05 useCollaboratorAppointments.ts:239 vs 20261019130000:58 (repo-layer)
- last seen: 2026-10-21T01:32:59Z

### L-017 - A design or spec correction that is not committed is not closed - the diff range is what the next verifier checks
- signal: `ac_gap` · recurrence: 1 feature(s) · scope: `spec` · harmful: 0
- features: collaborator-agenda
- evidence: design.md:71 corrected only in an uncommitted working tree at HEAD 6d74837 (spec)
- last seen: 2026-10-21T01:32:59Z

### L-018 - Assert the rendered message for every rejection criterion, not only the schema that produces it
- signal: `ac_gap` · recurrence: 1 feature(s) · scope: `forms` · harmful: 0
- features: collaborator-agenda
- evidence: src/components/areapj/AvailabilityForm.test.tsx:46-56 / AVAIL-05 (forms)
- last seen: 2026-10-21T05:06:33Z

### L-019 - Do not credit an edge case as covered by an existing schema clause until that clause is tested against the exact statement the spec describes.
- signal: `ac_gap` · recurrence: 1 feature(s) · scope: `spec` · harmful: 0
- features: project-task-creation-fixes
- evidence: .specs/features/project-task-creation-fixes/spec.md:105 (spec)
- last seen: 2026-10-22T05:23:58Z

### L-020 - When the spec demands a user-visible message but leaves its wording undefined, pin the exact string in the test.
- signal: `spec_precision_gap` · recurrence: 1 feature(s) · scope: `forms` · harmful: 0
- features: project-task-creation-fixes
- evidence: .specs/features/project-task-creation-fixes/spec.md:92 (forms) (+1 more)
- last seen: 2026-10-22T06:52:22Z

### L-021 - When a success criterion is already false of the pre-change baseline, pin the offender list to the exact pre-existing file instead of deleting the assertion.
- signal: `spec_deviation` · recurrence: 1 feature(s) · scope: `migrations` · harmful: 0
- features: project-task-creation-fixes
- evidence: tests/db/no-projects-backfill.test.ts:18 (migrations)
- last seen: 2026-10-22T05:23:58Z

### L-022 - Render a shared gated component exactly as the consumer that withholds the optional callback does, so the prop gate is proven to matter.
- signal: `surviving_mutant` · recurrence: 1 feature(s) · scope: `agenda` · harmful: 0
- features: collaborator-agenda
- evidence: M5 src/components/agenda/views/EventPopoverContent.tsx:43 (agenda)
- last seen: 2026-10-25T15:22:10Z

### L-023 - Vary one gate attribute per fixture (kind, status, callback) so each conjunct of a compound render condition is isolated.
- signal: `surviving_mutant` · recurrence: 1 feature(s) · scope: `agenda` · harmful: 0
- features: collaborator-agenda
- evidence: M1 src/components/agenda/views/EventPopoverContent.tsx:43 (agenda)
- last seen: 2026-10-25T15:22:10Z

### L-024 - When a notification resolves its recipient through a fallback, write the fallback and its empty-recipient outcome into the spec instead of leaving them implied.
- signal: `spec_precision_gap` · recurrence: 1 feature(s) · scope: `notifications` · harmful: 0
- features: collaborator-agenda
- evidence: ACK-03 (notifications)
- last seen: 2026-10-25T15:22:28Z

### L-025 - Pair every 'record the failed attempt' requirement with an explicit surfacing requirement, or the recorded failure stays invisible.
- signal: `spec_precision_gap` · recurrence: 1 feature(s) · scope: `notifications` · harmful: 0
- features: collaborator-agenda
- evidence: ACK-05 (notifications)
- last seen: 2026-10-25T15:22:28Z

### L-026 - Assert the surfaced failure verdict on the branch where the call cannot be verified, not only where the callee answers with a failure
- signal: `surviving_mutant` · recurrence: 1 feature(s) · scope: `notifications` · harmful: 0
- features: collaborator-agenda
- evidence: M3b (notifications)
- last seen: 2026-10-25T18:32:21Z

### L-027 - Enumerate in the spec exactly which outcomes count as the failure a user-visible notice requirement keys on
- signal: `spec_precision_gap` · recurrence: 1 feature(s) · scope: `notifications` · harmful: 0
- features: collaborator-agenda
- evidence: ACK-07 (notifications)
- last seen: 2026-10-25T18:32:49Z

### L-028 - State a fallback recipient's positive branch as its own WHEN/THEN; naming it only inside a failure condition leaves the send target inferable by elimination rather than specified.
- signal: `spec_precision_gap` · recurrence: 1 feature(s) · scope: `notifications` · harmful: 0
- features: collaborator-agenda
- evidence: spec.md ACK-03 (:218) / ACK-09 (:226) — gap A' in validation.md (notifications)
- last seen: 2026-10-25T19:37:04Z

### L-029 - A pure helper with no production caller is dead code, not coverage - wire every spec-required predicate into a code path before claiming the AC.
- signal: `ac_gap` · recurrence: 1 feature(s) · scope: `supabase/functions/_shared` · harmful: 0
- features: automations
- evidence: EDGE-05 (supabase/functions/_shared)
- last seen: 2026-11-18T08:32:30Z

### L-030 - Assert every conjunct of a SHALL-NOT separately, including the built artifact - scanning source does not prove the bundle is clean.
- signal: `ac_gap` · recurrence: 1 feature(s) · scope: `build` · harmful: 0
- features: automations
- evidence: AUTH-05 (build)
- last seen: 2026-11-18T08:32:30Z

### L-031 - Drive the exact failure branch the AC names, not a neighbouring one - a generic pre-step failure does not prove the named rejection path.
- signal: `ac_gap` · recurrence: 1 feature(s) · scope: `supabase/functions/_shared` · harmful: 0
- features: automations
- evidence: EDGE-02 (supabase/functions/_shared)
- last seen: 2026-11-18T08:32:30Z

### L-032 - Assert the retry count and delay array on every transient path, not just the terminal outcome - the outcome is identical with or without retries.
- signal: `surviving_mutant` · recurrence: 1 feature(s) · scope: `supabase/functions/_shared` · harmful: 0
- features: automations
- evidence: M1 (supabase/functions/_shared)
- last seen: 2026-11-18T08:32:30Z

### L-033 - When the same guard exists in two layers, mutating either alone survives - mutate the layer the test actually pins, or assert the redundant guard directly.
- signal: `surviving_mutant` · recurrence: 1 feature(s) · scope: `src` · harmful: 0
- features: automations
- evidence: M6 (src)
- last seen: 2026-11-18T08:32:30Z

### L-034 - When an AC says after the permitted retries, the spec must fix the count - an unspecified bound cannot be asserted and silently admits zero retries.
- signal: `spec_precision_gap` · recurrence: 1 feature(s) · scope: `spec` · harmful: 0
- features: automations
- evidence: FAIL-01 (spec)
- last seen: 2026-11-18T08:32:30Z

### L-035 - Resolve workspace ownership through parent records for indirectly scoped foreign keys even when actor RLS permits both workspaces.
- signal: `ac_gap` · recurrence: 1 feature(s) · scope: `database` · harmful: 0
- features: business-ai-autonomy
- evidence: AUTO-02 (database)
- last seen: 2026-12-03T01:23:28Z

### L-036 - Assert expiration refusal and zero persisted links in pairing tests in addition to success and reuse cases.
- signal: `ac_gap` · recurrence: 1 feature(s) · scope: `channels` · harmful: 0
- features: business-ai-autonomy
- evidence: TG-01 (channels)
- last seen: 2026-12-03T01:23:28Z

### L-037 - Verify assistant clarification through a tool-response scenario rather than prompt text assertions alone.
- signal: `ac_gap` · recurrence: 1 feature(s) · scope: `ai` · harmful: 0
- features: business-ai-autonomy
- evidence: F3 (ai)
- last seen: 2026-12-03T01:23:28Z

## Quarantined (failed when applied - ignore)

A confirmed lesson that recurred alongside failure. Kept for the maintainer to review.

_none_
