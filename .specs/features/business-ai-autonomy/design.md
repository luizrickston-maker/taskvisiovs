# Business AI Autonomy Design

Use the established React/Supabase stack. Domain code under `_shared/business-ai` is runtime independent (AD-003). A resource catalog limits all operations. PostgreSQL performs business data access as `authenticated` with the bound actor's claims and existing RLS; a service-only delegation wrapper is the sole way to supply a channel actor. Business workspace scoping and referenced-record checks add defense in depth.

The agent uses provider-native tool calling. It reads schemas and queries identifiers, executes server-side actions, and sees durable results before answering. Tool calls are bounded. Every mutation is audited/idempotent within a run. Unknown failures stop a run, which is not automatically reclaimed and replayed.

A single `business-ai` Edge Function routes app requests and Telegram webhook requests. App requests validate Supabase JWT. Telegram verifies the webhook secret, accepts private chats only, and resolves an expiring pairing code or a persisted link. Actor IDs supplied in incoming messages are never trusted. Telegram replies use a server-only bot token.

The existing business chat is switched to this executor. A channel settings panel manages pairing/revocation and shows execution history. Existing personal assistants and legacy WhatsApp endpoints remain separate. A capability document explicitly distinguishes resource operations from specialized external workflows.

Implicit dimensions: bounded text/tool rounds; explicit partial results; durable update/tool dedup; admin membership and RLS; per-actor run serialization; expiring codes/revocable links; run/action audit; external timeouts; existing SQL state guards.
