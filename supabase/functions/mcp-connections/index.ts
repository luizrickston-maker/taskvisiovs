import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.89.0';
import { createCanvaClient } from '../_shared/mcp/canva.ts';
import { createMCPHandler, type MCPActor, type MCPConnection, type PendingOAuth } from '../_shared/mcp/handler.ts';

const url = Deno.env.get('SUPABASE_URL')!;
const admin = createClient(url, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false, autoRefreshToken: false } });
const fail = (error: unknown) => { if (error) throw new Error('Database operation failed'); };
const scoped = (actor: MCPActor) => admin.from('mcp_connections').select('*').eq('user_id', actor.user_id).eq('workspace_id', actor.workspace_id).eq('provider', 'canva');

Deno.serve(createMCPHandler({
  config: { clientId: Deno.env.get('CANVA_MCP_CLIENT_ID'), clientSecret: Deno.env.get('CANVA_MCP_CLIENT_SECRET'), redirectUri: Deno.env.get('CANVA_MCP_REDIRECT_URI') },
  now: () => Date.now(), canva: createCanvaClient(),
  async authenticate(req, workspaceId) {
    const user = createClient(url, Deno.env.get('SUPABASE_ANON_KEY')!, { global: { headers: { Authorization: req.headers.get('Authorization')! } }, auth: { persistSession: false, autoRefreshToken: false } });
    const { data: identity, error } = await user.auth.getUser();
    if (error || !identity.user) return null;
    if (!workspaceId) {
      const result = await user.rpc('get_my_workspace_id');
      if (result.error || typeof result.data !== 'string') return null;
      workspaceId = result.data;
    }
    const check = await admin.rpc('is_workspace_admin', { _workspace_id: workspaceId, _user_id: identity.user.id });
    if (check.error || check.data !== true) return null;
    return { user_id: identity.user.id, workspace_id: workspaceId };
  },
  async get(actor) { const { data, error } = await scoped(actor).maybeSingle(); fail(error); return data as MCPConnection | null; },
  async pending(row) { const { error } = await admin.from('mcp_oauth_pending').upsert({ ...row, consumed_at: null }, { onConflict: 'user_id,workspace_id,provider' }); fail(error); },
  async take(hash, actor) { const { data, error } = await admin.rpc('mcp_take_oauth', { p_hash: hash, p_user: actor.user_id, p_workspace: actor.workspace_id }); fail(error); return (data?.[0] ?? null) as PendingOAuth | null; },
  async finish(hash, actor, value) { const { error } = await admin.rpc('mcp_finish_oauth', { p_hash: hash, p_user: actor.user_id, p_workspace: actor.workspace_id, p_connection: value }); fail(error); },
  async disconnect(actor) { const { error } = await admin.rpc('mcp_disconnect', { p_user: actor.user_id, p_workspace: actor.workspace_id }); fail(error); },
  async lease(actor, revision) {
    const now = Date.now();
    const { data, error } = await admin.from('mcp_connections').update({ refresh_lock_until: new Date(now + 90000).toISOString() })
      .eq('user_id', actor.user_id).eq('workspace_id', actor.workspace_id).eq('provider', 'canva').eq('revision', revision).lt('refresh_lock_until', new Date(now).toISOString()).select('revision');
    fail(error); return data?.length === 1;
  },
  async update(actor, revision, values) {
    const { data, error } = await admin.from('mcp_connections').update(values).eq('user_id', actor.user_id).eq('workspace_id', actor.workspace_id).eq('provider', 'canva').eq('revision', revision).select('revision');
    fail(error); return data?.length === 1;
  },
}));
