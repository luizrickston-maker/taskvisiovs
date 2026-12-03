# Publication record

Published 2026-12-03 (America/Sao_Paulo), authorized by the user's instruction to put this change in production.

- Runtime code: `42d10f1bc82a0c9c716794dccbd41beee32e111b`.
- Supabase: `gvjvwirlgzrmmeekpyzh` (taskvision migracao), production.
- Dry-run identified only `20261203110533_mcp_canva_connections.sql`; applied successfully without seeds, roles or vault changes.
- `mcp-connections` deployed through the API bundler. POST without Authorization returns 401 with `Sessao invalida` (localized response).
- Read-only database check: migration_count=1, rls_tables=2; authenticated_can_read_tokens=false, anon_can_read_pending=false, authenticated_can_finish=false, service_can_finish=true. No stored credential values were read.
- Public callback configured in `CANVA_MCP_REDIRECT_URI`: `https://taskvisiovs.vercel.app/auth/canva/callback`.
- GitHub/Vercel Production success: `https://vercel.com/taskvision-s-projects/taskvisiovs/6XvqhtbHLM236V14s4bqjawHThR9`, GitHub deployment 8255992232.
- Public site and `/auth/canva/callback`: 200. Entry `index-DUkVokNx.js`; automation chunk `AutomacoesPage-6VcF61Hw.js` contains search/catalog, Canva and MCP; callback chunk `CanvaCallbackPage-BkOxDI8_.js` contains Canva/MCP. These asset names record this release, not permanent filenames.

Activation still pending: Canva application credentials Client ID and Client Secret, provider-side callback registration and individual account consent. Only redirect URI was present among CANVA configuration names after publication. No live account authorization or design operation was performed. See the activation steps in docs/automation-connections.md.

The following documentation-only commit records the release without changing runtime behavior.
