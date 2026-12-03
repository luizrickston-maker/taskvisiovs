import { describe, expect, it, vi } from 'vitest';
import { CANVA_MCP_URL, createCanvaClient } from './canva';

const reply=(body:unknown,headers:Record<string,string>={})=>new Response(JSON.stringify(body),{headers:{'Content-Type':'application/json',...headers}});
describe('Canva MCP transport',()=>{
  it.each([false,true])('MCP-03: initializes, notifies and discovers paginated tools over SSE=%s',async(sse)=>{
    let pages=0;
    const fetcher=vi.fn(async(_url:string|URL|Request,init?:RequestInit)=>{
      if(init?.method==='DELETE')return new Response(null,{status:204});
      const request=JSON.parse(String(init?.body));
      if(request.method==='notifications/initialized')return new Response(null,{status:202});
      const result=request.method==='initialize'?{protocolVersion:'2025-06-18',capabilities:{tools:{}}}:++pages===1?{tools:[{name:'search-designs',description:'Find designs'}],nextCursor:'page2'}:{tools:[{name:'get-design'}]};
      if(sse) return new Response(`data: ${JSON.stringify({jsonrpc:'2.0',method:'notifications/progress'})}\n\ndata: ${JSON.stringify({jsonrpc:'2.0',id:request.id,result})}\n\n`,{headers:{'Content-Type':'text/event-stream','Mcp-Session-Id':'session'}});
      return reply({jsonrpc:'2.0',id:request.id,result},{'Mcp-Session-Id':'session'});
    });
    expect(await createCanvaClient(fetcher as typeof fetch).tools('secret-token')).toEqual([{name:'search-designs',description:'Find designs'},{name:'get-design',description:''}]);
    const requests=fetcher.mock.calls.filter(([,init])=>init?.method==='POST').map(([,init])=>JSON.parse(String(init?.body)));
    expect(requests.map(r=>r.method)).toEqual(['initialize','notifications/initialized','tools/list','tools/list']);
    expect(requests[3].params).toEqual({cursor:'page2'});
    expect(fetcher.mock.calls.every(([url])=>url===CANVA_MCP_URL)).toBe(true);
    expect(fetcher.mock.calls[2][1]?.headers).toMatchObject({'Mcp-Session-Id':'session','MCP-Protocol-Version':'2025-06-18',Authorization:'Bearer secret-token'});
  });
  it('MCP-03: provider failure never leaks returned tokens or claims discovery',async()=>{
    const fetcher=vi.fn(async()=>new Response('secret-token',{status:401}));
    await expect(createCanvaClient(fetcher as typeof fetch).tools('secret-token')).rejects.toMatchObject({status:401,message:'Não foi possível verificar o MCP do Canva. Tente verificar novamente ou reconecte.'});
  });
  it('MCP-03: rejects a JSON-RPC error or mismatched response ID',async()=>{
    for(const payload of [{id:1,error:{message:'private-token'}},{id:99,result:{}}]){
      await expect(createCanvaClient(vi.fn(async()=>reply(payload)) as typeof fetch).tools('private-token')).rejects.toThrow(/MCP/);
    }
  });
  it('MCP-01: discovers trusted official metadata and rejects changed token hosts',async()=>{
    const metadata={issuer:'https://www.canva.com',authorization_endpoint:'https://www.canva.com/api/oauth/authorize',token_endpoint:'https://api.canva.com/auth/v1/oauth/token',code_challenge_methods_supported:['S256']};
    const fetcher=vi.fn(async(url:string|URL|Request)=>reply(String(url).includes('oauth-protected-resource')?{resource:CANVA_MCP_URL,authorization_servers:['https://www.canva.com'],scopes_supported:['design:meta:read']}:metadata));
    expect(await createCanvaClient(fetcher as typeof fetch).metadata()).toMatchObject({tokenEndpoint:metadata.token_endpoint,scopes:['design:meta:read']});
    metadata.token_endpoint='https://attacker.test/token';
    await expect(createCanvaClient(fetcher as typeof fetch).metadata()).rejects.toThrow('configuração oficial');
  });
  it('MCP-03/05: exchanges credentials only at the official token endpoint and computes expiry',async()=>{
    const fetcher=vi.fn(async()=>reply({access_token:'access',refresh_token:'refresh',expires_in:3600}));
    const form=new URLSearchParams({grant_type:'authorization_code',code:'code',code_verifier:'verifier'});
    expect(await createCanvaClient(fetcher as typeof fetch).tokens('client','secret',form,0)).toEqual({access_token:'access',refresh_token:'refresh',expires_at:'1970-01-01T01:00:00.000Z'});
    expect(fetcher.mock.calls[0]).toEqual(['https://api.canva.com/auth/v1/oauth/token',expect.objectContaining({redirect:'error',body:form,headers:expect.objectContaining({Authorization:`Basic ${btoa('client:secret')}`})})]);
  });
});
