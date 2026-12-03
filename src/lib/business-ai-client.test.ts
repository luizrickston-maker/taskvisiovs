import { describe,expect,it,vi } from 'vitest';
import { askBusinessAI } from './business-ai-client';
const params={url:'https://local',publicKey:'public',token:'user-session',input:'Crie Film',requestId:'request-12345'};
describe('business-ai-client',()=>{
 it('UI-01 sends only the request to the server and strips legacy commands',async()=>{
   const fetcher=vi.fn(async(_url:RequestInfo|URL,_options?:RequestInit)=>new Response(JSON.stringify({text:'Criado\n[CREATE_PROJECT: nome="Duplicate"]',run_id:'run'})));
   expect(await askBusinessAI(params,fetcher)).toBe('Criado');
   expect(fetcher.mock.calls[0][0]).toBe('https://local/functions/v1/business-ai');
   expect(JSON.parse(fetcher.mock.calls[0][1]!.body as string)).toEqual({action:'chat',input:'Crie Film',request_id:'request-12345'});
 });
 it('UI-01 surfaces JSON errors even on HTTP 200',async()=>{
   await expect(askBusinessAI(params,async()=>new Response(JSON.stringify({error:'Provedor indisponivel'})))).rejects.toThrow('Provedor indisponivel');
 });
 it('reports uncertain outcome after a network interruption',async()=>{
   await expect(askBusinessAI(params,async()=>{throw new Error('offline');})).rejects.toThrow('consulte o historico');
 });
});
