export const CANVA_MCP_URL = 'https://api.canva.com/connect/v1/mcp';
const RESOURCE_METADATA = 'https://api.canva.com/.well-known/oauth-protected-resource/connect/v1/mcp';
const AUTH_METADATA = 'https://www.canva.com/.well-known/oauth-authorization-server';
export type MCPTool = { name: string; description: string };
export type CanvaTokens = { access_token: string; refresh_token: string | null; expires_at: string };
export class MCPError extends Error {
  constructor(public status: number, message: string) { super(message); }
}
const object = (value: unknown): Record<string, unknown> => {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new MCPError(502, 'Resposta inválida do Canva.');
  return value as Record<string, unknown>;
};
const safeFetch = async (fetcher: typeof fetch, url: string, init?: RequestInit) => {
  try { return await fetcher(url, { ...init, redirect: 'error', signal: AbortSignal.timeout(60_000) }); }
  catch { throw new MCPError(502, 'O Canva não respondeu. Tente novamente.'); }
};

// Read bounded bodies; SSE can remain open after its matching response arrives.
async function rpcResponse(response: Response, id: number): Promise<Record<string, unknown>> {
  if (!response.body) throw new MCPError(502, 'Resposta vazia do Canva.');
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  const sse = response.headers.get('content-type')?.includes('text/event-stream');
  let buffer = '', bytes = 0;
  try {
    while (true) {
      const { value, done } = await reader.read();
      bytes += value?.byteLength ?? 0;
      if (bytes > 2_000_000) throw new MCPError(502, 'Resposta do Canva excedeu o limite.');
      buffer += decoder.decode(value, { stream: !done });
      if (sse) {
        let boundary: RegExpExecArray | null;
        while ((boundary = /\r?\n\r?\n/.exec(buffer))) {
          const event = buffer.slice(0, boundary.index);
          buffer = buffer.slice(boundary.index + boundary[0].length);
          const data = event.split(/\r?\n/).filter(line => line.startsWith('data:')).map(line => line.slice(5).trimStart()).join('\n');
          if (!data) continue;
          const message = object(JSON.parse(data));
          if (message.id === id) return message;
        }
      } else if (done) {
        const message = object(JSON.parse(buffer));
        if (message.id === id) return message;
      }
      if (done) throw new MCPError(502, 'O Canva não retornou a resposta MCP esperada.');
    }
  } finally { await reader.cancel().catch(() => {}); }
}

export function createCanvaClient(fetcher: typeof fetch = fetch) {
  return {
    async metadata() {
      const [resource, auth] = await Promise.all([
        safeFetch(fetcher, RESOURCE_METADATA), safeFetch(fetcher, AUTH_METADATA),
      ]);
      if (!resource.ok || !auth.ok) throw new MCPError(502, 'Não foi possível consultar a autorização do Canva.');
      const r = object(await resource.json()), a = object(await auth.json());
      if (r.resource !== CANVA_MCP_URL || !Array.isArray(r.authorization_servers) || !r.authorization_servers.includes('https://www.canva.com') ||
          a.issuer !== 'https://www.canva.com' || a.authorization_endpoint !== 'https://www.canva.com/api/oauth/authorize' ||
          a.token_endpoint !== 'https://api.canva.com/auth/v1/oauth/token' || !Array.isArray(a.code_challenge_methods_supported) || !a.code_challenge_methods_supported.includes('S256')) {
        throw new MCPError(502, 'A configuração oficial do Canva mudou. Verifique a integração.');
      }
      const scopes = Array.isArray(r.scopes_supported) ? r.scopes_supported.filter((scope): scope is string => typeof scope === 'string' && /^[a-z_:]+$/.test(scope)) : [];
      if (!scopes.length) throw new MCPError(502, 'O Canva não informou as permissões MCP.');
      return { authorizationEndpoint: a.authorization_endpoint, tokenEndpoint: a.token_endpoint, scopes };
    },
    async tokens(clientId: string, clientSecret: string, form: URLSearchParams, now: number): Promise<CanvaTokens> {
      const response = await safeFetch(fetcher, 'https://api.canva.com/auth/v1/oauth/token', {
        method: 'POST', headers: { Authorization: `Basic ${btoa(`${clientId}:${clientSecret}`)}`, 'Content-Type': 'application/x-www-form-urlencoded' }, body: form,
      });
      if (!response.ok) throw new MCPError(response.status === 400 || response.status === 401 ? 401 : 502, 'Não foi possível autorizar o Canva. Reconecte sua conta.');
      const body = object(await response.json());
      if (typeof body.access_token !== 'string' || !body.access_token || typeof body.expires_in !== 'number' || body.expires_in <= 0 || !Number.isFinite(body.expires_in)) throw new MCPError(502, 'O Canva retornou uma autorização inválida.');
      return { access_token: body.access_token, refresh_token: typeof body.refresh_token === 'string' ? body.refresh_token : null, expires_at: new Date(now + body.expires_in * 1000).toISOString() };
    },
    async tools(accessToken: string): Promise<MCPTool[]> {
      let session: string | null = null, version = '2025-06-18', id = 0;
      const rpc = async (method: string, params?: Record<string, unknown>, notification = false) => {
        const current = ++id;
        const headers: Record<string, string> = { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream' };
        if (session) headers['Mcp-Session-Id'] = session;
        if (method !== 'initialize') headers['MCP-Protocol-Version'] = version;
        const response = await safeFetch(fetcher, CANVA_MCP_URL, { method: 'POST', headers, body: JSON.stringify({ jsonrpc: '2.0', ...(notification ? {} : { id: current }), method, ...(params ? { params } : {}) }) });
        if (!response.ok) throw new MCPError(response.status === 401 || response.status === 403 ? 401 : 502, 'Não foi possível verificar o MCP do Canva. Tente verificar novamente ou reconecte.');
        if (method === 'initialize') session = response.headers.get('Mcp-Session-Id');
        if (notification) { await response.body?.cancel(); return {}; }
        const message = await rpcResponse(response, current);
        if (message.error) throw new MCPError(502, 'O Canva recusou a consulta de ferramentas MCP.');
        return object(message.result);
      };
      try {
        const initialized = await rpc('initialize', { protocolVersion: version, capabilities: {}, clientInfo: { name: 'TaskVision', version: '1.0.0' } });
        if (!['2025-03-26', '2025-06-18', '2025-11-25'].includes(String(initialized.protocolVersion))) throw new MCPError(502, 'Versão MCP do Canva incompatível.');
        version = String(initialized.protocolVersion);
        await rpc('notifications/initialized', undefined, true);
        const tools: MCPTool[] = [];
        let cursor: string | undefined;
        for (let page = 0; page < 10; page++) {
          const result = await rpc('tools/list', cursor ? { cursor } : {});
          if (!Array.isArray(result.tools)) throw new MCPError(502, 'Catálogo MCP inválido.');
          for (const raw of result.tools) {
            const tool = object(raw);
            if (typeof tool.name !== 'string' || !tool.name || tool.name.length > 200) throw new MCPError(502, 'Ferramenta MCP inválida.');
            tools.push({ name: tool.name, description: typeof tool.description === 'string' ? tool.description.slice(0, 500) : '' });
          }
          if (tools.length > 500) throw new MCPError(502, 'Catálogo MCP excedeu o limite.');
          if (!result.nextCursor) return tools;
          if (typeof result.nextCursor !== 'string' || result.nextCursor === cursor) throw new MCPError(502, 'Paginação MCP inválida.');
          cursor = result.nextCursor;
        }
        throw new MCPError(502, 'Catálogo MCP excedeu o limite de páginas.');
      } finally {
        if (session) await safeFetch(fetcher, CANVA_MCP_URL, { method: 'DELETE', headers: { Authorization: `Bearer ${accessToken}`, 'Mcp-Session-Id': session, 'MCP-Protocol-Version': version } }).catch(() => {});
      }
    },
  };
}
