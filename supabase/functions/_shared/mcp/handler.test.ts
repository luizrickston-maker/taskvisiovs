import { webcrypto } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createMCPHandler, stateHash, type MCPActor, type MCPConnection, type MCPDeps, type PendingOAuth } from './handler';
import { MCPError } from './canva';

const actor: MCPActor = {user_id:'11111111-1111-4111-8111-111111111101',workspace_id:'22222222-2222-4222-8222-222222222201'};
const now=Date.parse('2026-12-03T12:00:00Z');
let deps:MCPDeps, saved:PendingOAuth|null, connection:MCPConnection|null;
const request=(body:unknown,auth=true)=>new Request('https://local/mcp-connections',{method:'POST',headers:{...(auth?{Authorization:'Bearer user-token'}:{}),'Content-Type':'application/json'},body:JSON.stringify(body)});
const run=(body:unknown,auth=true)=>createMCPHandler(deps)(request(body,auth));
beforeEach(()=>{
  vi.stubGlobal('crypto', webcrypto);
  saved=null;connection=null;
  deps={config:{clientId:'client-id',clientSecret:'private-client-secret',redirectUri:'https://app.test/auth/canva/callback'},now:()=>now,
    authenticate:vi.fn(async()=>actor),get:vi.fn(async()=>connection),
    canva:{metadata:vi.fn(async()=>({authorizationEndpoint:'https://www.canva.com/api/oauth/authorize',tokenEndpoint:'https://api.canva.com/auth/v1/oauth/token',scopes:['design:meta:read']})),tokens:vi.fn(async()=>({access_token:'private-access',refresh_token:'private-refresh',expires_at:new Date(now+3600000).toISOString()})),tools:vi.fn(async()=>[{name:'search-designs',description:'Search designs'}])},
    pending:vi.fn(async row=>{saved=row;}),take:vi.fn(async(hash,a)=>{if(saved?.state_hash===hash&&a.user_id===saved.user_id&&a.workspace_id===saved.workspace_id){const result=saved;saved=null;return result;}return null;}),
    finish:vi.fn(async()=>{}),disconnect:vi.fn(async()=>{connection=null;saved=null;}),lease:vi.fn(async()=>true),update:vi.fn(async()=>true),
  };
});
afterEach(()=>vi.unstubAllGlobals());
const existing=()=>{connection={...actor,provider:'canva',access_token:'private-access',refresh_token:'private-refresh',expires_at:new Date(now+3600000).toISOString(),tools:[{name:'search-designs',description:'Search'}],verified_at:new Date(now).toISOString(),requires_reconnect:false,revision:'revision'};return connection;};

describe('MCP authorized connection lifecycle',()=>{
  it('MCP-01: starts PKCE with expiring hashed state bound to actor and no verifier/client secret exposure',async()=>{
    const response=await run({action:'start'});expect(response.status).toBe(200);const body=await response.json();
    const url=new URL(body.authorize_url);
    expect(url.origin+url.pathname).toBe('https://www.canva.com/api/oauth/authorize');
    expect(url.searchParams.get('code_challenge_method')).toBe('S256');
    expect(url.searchParams.get('resource')).toBe('https://api.canva.com/connect/v1/mcp');
    expect(saved).toMatchObject({...actor,state_hash:await stateHash(body.state),expires_at:new Date(now+600000).toISOString()});
    expect(saved!.verifier).toHaveLength(64);
    const digest=Buffer.from(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(saved!.verifier))).toString('base64url');
    expect(url.searchParams.get('code_challenge')).toBe(digest);
    expect(JSON.stringify(body)).not.toContain(saved!.verifier);expect(JSON.stringify(body)).not.toContain('private-client-secret');
  });
  it('MCP-02: missing authentication and non-admin requests do not reach storage or Canva',async()=>{
    expect((await run({action:'start'},false)).status).toBe(401);
    deps.authenticate=vi.fn(async()=>null);
    expect((await run({action:'start'})).status).toBe(403);
    expect(deps.canva.metadata).not.toHaveBeenCalled();expect(deps.pending).not.toHaveBeenCalled();
  });
  it('MCP-02: invalid, expired or replayed state never exchanges a token',async()=>{
    expect((await run({action:'complete',state:'forged',code:'code'})).status).toBe(400);
    expect((await run({action:'complete',state:'a'.repeat(64),code:'code'})).status).toBe(400);
    deps.take=vi.fn(async()=>({...actor,provider:'canva',state_hash:'a'.repeat(64),verifier:'v'.repeat(64),redirect_uri:'https://app.test/auth/canva/callback',expires_at:new Date(now-1).toISOString()}));
    expect((await run({action:'complete',state:'a'.repeat(64),code:'code'})).status).toBe(400);
    expect(deps.canva.tokens).not.toHaveBeenCalled();expect(deps.finish).not.toHaveBeenCalled();
  });
  it('MCP-03: valid completion discovers tools before safe success and cannot be replayed',async()=>{
    const start=await(await run({action:'start'})).json();const verifier=saved!.verifier;
    const result=await run({action:'complete',state:start.state,code:'code',workspace_id:actor.workspace_id});
    expect(result.status).toBe(200);const body=await result.json();
    expect(body).toMatchObject({status:'connected',tools:[{name:'search-designs',description:'Search designs'}]});
    const args=vi.mocked(deps.canva.tokens).mock.calls[0];
    expect(args.slice(0,2)).toEqual(['client-id','private-client-secret']);expect(args[2].get('code_verifier')).toBe(verifier);
    expect(deps.finish).toHaveBeenCalledWith(await stateHash(start.state),actor,expect.objectContaining({access_token:'private-access',tools:body.tools}));
    expect(JSON.stringify(body)).not.toContain('private-');
    expect((await run({action:'complete',state:start.state,code:'code'})).status).toBe(400);
    expect(deps.canva.tokens).toHaveBeenCalledTimes(1);
  });
  it('MCP-03: failed MCP discovery never persists a successful connection',async()=>{
    const start=await(await run({action:'start'})).json();
    deps.canva.tools=vi.fn(async()=>{throw new MCPError(502,'MCP indisponível');});
    const response=await run({action:'complete',state:start.state,code:'code'});
    expect(response.status).toBe(502);expect(await response.json()).toEqual({error:'MCP indisponível'});
    expect(deps.finish).not.toHaveBeenCalled();
  });
  it('MCP-04: status contains only safe metadata, scoped to the authorized workspace',async()=>{
    existing();const response=await run({action:'status',workspace_id:actor.workspace_id});
    expect(await response.json()).toEqual({configured:true,status:'connected',tools:connection!.tools,verified_at:connection!.verified_at,expires_at:connection!.expires_at,workspace_id:actor.workspace_id});
    expect(deps.authenticate).toHaveBeenCalledWith(expect.any(Request),actor.workspace_id);
    expect(deps.get).toHaveBeenCalledWith(actor);
  });
  it('MCP-05: refreshes expiring tokens under lease and persists rotation before discovery',async()=>{
    existing().expires_at=new Date(now-1).toISOString();
    const response=await run({action:'check'});expect(response.status).toBe(200);
    expect(deps.lease).toHaveBeenCalledWith(actor,'revision');
    expect(vi.mocked(deps.canva.tokens).mock.calls[0][2].get('grant_type')).toBe('refresh_token');
    expect(vi.mocked(deps.update).mock.calls[0]).toEqual([actor,'revision',expect.objectContaining({access_token:'private-access',refresh_token:'private-refresh'})]);
    expect(deps.update).toHaveBeenCalledWith(actor,'revision',expect.objectContaining({tools:[{name:'search-designs',description:'Search designs'}],requires_reconnect:false}));
  });
  it('MCP-05: concurrent refresh refuses without provider calls; revoked tokens require reconnect',async()=>{
    existing().expires_at=new Date(now-1).toISOString();deps.lease=vi.fn(async()=>false);
    expect((await run({action:'check'})).status).toBe(409);expect(deps.canva.tokens).not.toHaveBeenCalled();
    deps.lease=vi.fn(async()=>true);deps.canva.tokens=vi.fn(async()=>{throw new MCPError(401,'Reconecte');});
    expect((await run({action:'check'})).status).toBe(401);
    expect(deps.update).toHaveBeenCalledWith(actor,'revision',{requires_reconnect:true});
    expect(deps.update).toHaveBeenLastCalledWith(actor,'revision',{refresh_lock_until:new Date(0).toISOString()});
  });
  it('MCP-05: rotated tokens survive a later MCP failure, stale updates never report success',async()=>{
    existing().expires_at=new Date(now-1).toISOString();deps.canva.tools=vi.fn(async()=>{throw new MCPError(502,'Temporariamente indisponível');});
    expect((await run({action:'check'})).status).toBe(502);
    expect(deps.update).toHaveBeenCalledWith(actor,'revision',expect.objectContaining({refresh_token:'private-refresh'}));
    deps.update=vi.fn(async()=>false);
    expect((await run({action:'check'})).status).toBe(409);
  });
  it('MCP-06: disconnect removes only the authorized actor without calling provider tools',async()=>{
    existing();expect(await(await run({action:'disconnect'})).json()).toMatchObject({status:'disconnected'});
    expect(deps.disconnect).toHaveBeenCalledWith(actor);expect(connection).toBeNull();expect(deps.canva.tools).not.toHaveBeenCalled();
  });
  it('MCP-07: missing configuration and unexpected failures never leak server secrets',async()=>{
    deps.config={};expect(await(await run({action:'status'})).json()).toMatchObject({configured:false,status:'disconnected'});
    expect((await run({action:'start'})).status).toBe(503);
    deps.get=vi.fn(async()=>{throw new Error('private-client-secret');});
    const response=await run({action:'status'});expect(response.status).toBe(500);expect(await response.text()).not.toContain('private-client-secret');
  });
  it('MCP-07: removing app credentials disables a previously stored connection',async()=>{
    existing();deps.config={};
    const response=await run({action:'status'});
    expect(await response.json()).toMatchObject({configured:false,status:'disconnected'});
    expect((await run({action:'check'})).status).toBe(503);expect(deps.canva.tools).not.toHaveBeenCalled();
  });
});
