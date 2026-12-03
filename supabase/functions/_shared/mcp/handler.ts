import { CANVA_MCP_URL, MCPError, type CanvaTokens, type MCPTool, type createCanvaClient } from './canva.ts';

export type MCPActor = { user_id: string; workspace_id: string };
export type MCPConnection = CanvaTokens & MCPActor & { provider: 'canva'; tools: MCPTool[]; verified_at: string; requires_reconnect: boolean; revision: string };
export type PendingOAuth = MCPActor & { provider: 'canva'; state_hash: string; verifier: string; redirect_uri: string; expires_at: string };
export interface MCPDeps {
  authenticate(req: Request, workspaceId?: string): Promise<MCPActor | null>;
  config: { clientId?: string; clientSecret?: string; redirectUri?: string };
  canva: ReturnType<typeof createCanvaClient>;
  now(): number;
  get(actor: MCPActor): Promise<MCPConnection | null>;
  pending(row: PendingOAuth): Promise<void>;
  take(hash: string, actor: MCPActor): Promise<PendingOAuth | null>;
  finish(hash: string, actor: MCPActor, value: CanvaTokens & { tools: MCPTool[] }): Promise<void>;
  disconnect(actor: MCPActor): Promise<void>;
  lease(actor: MCPActor, revision: string): Promise<boolean>;
  update(actor: MCPActor, revision: string, values: Record<string, unknown>): Promise<boolean>;
}
const headers = { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization,apikey,content-type,x-client-info', 'Access-Control-Allow-Methods': 'POST, OPTIONS', 'Cache-Control': 'no-store' };
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers });
const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
const random = () => Array.from(crypto.getRandomValues(new Uint8Array(32)), byte => byte.toString(16).padStart(2, '0')).join('');
export async function stateHash(value: string) {
  return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value))), byte => byte.toString(16).padStart(2, '0')).join('');
}
const status = (row: MCPConnection | null, configured: boolean, now: number) => ({
  configured, status: !configured || !row ? 'disconnected' : row.requires_reconnect || Date.parse(row.expires_at) <= now ? 'requires_reconnect' : 'connected',
  tools: row?.tools ?? [], verified_at: row?.verified_at ?? null, expires_at: row?.expires_at ?? null,
});

export function createMCPHandler(deps: MCPDeps) {
  return async (req: Request): Promise<Response> => {
    if (req.method === 'OPTIONS') return new Response(null, { headers });
    if (req.method !== 'POST') return json({ error: 'Método não permitido.' }, 405);
    try {
      if (!req.headers.get('Authorization')?.startsWith('Bearer ')) return json({ error: 'Sessão inválida.' }, 401);
      const raw = await req.text();
      if (raw.length > 16000) return json({ error: 'Solicitação muito grande.' }, 413);
      let body: Record<string, unknown>;
      try { body = JSON.parse(raw); if (!body || typeof body !== 'object' || Array.isArray(body)) throw new Error(); }
      catch { return json({ error: 'Solicitação inválida.' }, 400); }
      if (body.workspace_id !== undefined && (typeof body.workspace_id !== 'string' || !uuid.test(body.workspace_id))) return json({ error: 'Empresa inválida.' }, 400);
      const actor = await deps.authenticate(req, body.workspace_id as string | undefined);
      if (!actor) return json({ error: 'Sem acesso administrativo a esta empresa.' }, 403);
      const configured = !!(deps.config.clientId && deps.config.clientSecret && deps.config.redirectUri);
      if (body.action === 'status') return json({ ...status(await deps.get(actor), configured, deps.now()), workspace_id: actor.workspace_id });
      if (body.action === 'disconnect') { await deps.disconnect(actor); return json(status(null, configured, deps.now())); }
      if (!['start', 'complete', 'check'].includes(String(body.action))) return json({ error: 'Ação inválida.' }, 400);
      if (!configured) return json({ error: 'O Canva precisa ser configurado no servidor antes de conectar.', configured: false }, 503);
      const { clientId, clientSecret, redirectUri } = deps.config as { clientId: string; clientSecret: string; redirectUri: string };
      if (body.action === 'start') {
        const redirect = new URL(redirectUri);
        if (redirect.protocol !== 'https:' || redirect.search || redirect.hash) throw new MCPError(503, 'A URL de retorno do Canva precisa ser configurada no servidor.');
        const metadata = await deps.canva.metadata();
        const state = random(), verifier = random();
        const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier)));
        const challenge = btoa(String.fromCharCode(...digest)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
        await deps.pending({ ...actor, provider: 'canva', state_hash: await stateHash(state), verifier, redirect_uri: redirectUri, expires_at: new Date(deps.now() + 600000).toISOString() });
        const url = new URL(metadata.authorizationEndpoint);
        url.search = new URLSearchParams({ response_type: 'code', client_id: clientId, redirect_uri: redirectUri, scope: metadata.scopes.join(' '), state, code_challenge: challenge, code_challenge_method: 'S256', resource: CANVA_MCP_URL }).toString();
        return json({ authorize_url: url.toString(), state, workspace_id: actor.workspace_id });
      }
      if (body.action === 'complete') {
        if (typeof body.state !== 'string' || !/^[a-f0-9]{64}$/.test(body.state) || typeof body.code !== 'string' || !body.code || body.code.length > 4096) return json({ error: 'Autorização inválida.' }, 400);
        const hash = await stateHash(body.state);
        const pending = await deps.take(hash, actor);
        if (!pending || Date.parse(pending.expires_at) <= deps.now()) return json({ error: 'Autorização expirada ou já utilizada. Conecte novamente.' }, 400);
        const tokens = await deps.canva.tokens(clientId, clientSecret, new URLSearchParams({ grant_type: 'authorization_code', code: body.code, code_verifier: pending.verifier, redirect_uri: pending.redirect_uri, resource: CANVA_MCP_URL }), deps.now());
        const tools = await deps.canva.tools(tokens.access_token);
        await deps.finish(hash, actor, { ...tokens, tools });
        return json({ configured: true, status: 'connected', tools, verified_at: new Date(deps.now()).toISOString(), expires_at: tokens.expires_at });
      }
      const connection = await deps.get(actor);
      if (!connection) return json({ error: 'Conecte sua conta Canva primeiro.' }, 409);
      if (!await deps.lease(actor, connection.revision)) return json({ error: 'Outra verificação está em andamento. Aguarde e tente novamente.' }, 409);
      try {
        let tokens: CanvaTokens = connection;
        if (Date.parse(connection.expires_at) <= deps.now() + 60000) {
          if (!connection.refresh_token) throw new MCPError(401, 'A autorização expirou. Reconecte sua conta Canva.');
          tokens = await deps.canva.tokens(clientId, clientSecret, new URLSearchParams({ grant_type: 'refresh_token', refresh_token: connection.refresh_token }), deps.now());
          tokens.refresh_token ??= connection.refresh_token;
          // Persist rotated refresh tokens even if the subsequent MCP check fails.
          if (!await deps.update(actor, connection.revision, { ...tokens })) throw new MCPError(409, 'A conexão foi alterada. Atualize a página.');
        }
        const tools = await deps.canva.tools(tokens.access_token);
        const verified_at = new Date(deps.now()).toISOString();
        if (!await deps.update(actor, connection.revision, { tools, verified_at, requires_reconnect: false, revision: crypto.randomUUID(), refresh_lock_until: new Date(0).toISOString() })) throw new MCPError(409, 'A conexão foi alterada. Atualize a página.');
        return json({ configured: true, status: 'connected', tools, verified_at, expires_at: tokens.expires_at });
      } catch (error) {
        if (error instanceof MCPError && error.status === 401) await deps.update(actor, connection.revision, { requires_reconnect: true });
        throw error;
      } finally { await deps.update(actor, connection.revision, { refresh_lock_until: new Date(0).toISOString() }); }
    } catch (error) {
      return json({ error: error instanceof MCPError ? error.message : 'Não foi possível concluir a conexão Canva. Tente novamente.' }, error instanceof MCPError ? error.status : 500);
    }
  };
}
