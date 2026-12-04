import { describe,expect,it,vi } from 'vitest';
import { createBusinessHandler,telegramChunks,type BusinessHTTPDeps } from './http';
import type { AgentResult, ToolCall } from './agent';
const refusal='Field assigned_to on project_tasks expects a UUID id; use list to obtain it before writing.';
const action=(id:string,ok:boolean,extra:Record<string,unknown>={})=>({call:{id,name:'business',arguments:{operation:'create',resource:'project_tasks',data:{}}} as ToolCall,result:{ok,...(ok?extra:{error:refusal})}});
const runResult=(text:string,actions:AgentResult['actions'],limited=false):AgentResult=>({text,actions,limited});
const actor={userId:'manager',workspaceId:'business'};
const update={update_id:42,message:{chat:{type:'private',id:123},from:{id:123,is_bot:false},text:'Crie projeto Film'}};
function setup() {
 const saved=new Map<string,{id:string;text?:string;delivered?:boolean}>();
 const deps:BusinessHTTPDeps={webhookSecret:'hook-secret',authenticate:async()=>actor,isAdmin:async()=>true,pair:async()=>({code:'pair'}),status:async()=>({runs:[]}),revoke:async()=>{},consumePair:async()=>({}),resolveSender:async()=>actor,
 claim:async(_actor,key)=>{if(saved.has(key)) return {...saved.get(key)!,kind:'cached'};saved.set(key,{id:key});return {id:key,kind:'new'};},
 run:vi.fn(async()=>({text:'Projeto Film criado.',actions:[],limited:false})),finish:async(id,text)=>{saved.set(id,{id,text});},send:vi.fn(async()=>{}),delivered:async(id)=>{saved.get(id)!.delivered=true;}};
 const handler=createBusinessHandler(deps);
 const req=(body:unknown=update,secret='hook-secret',path='telegram')=>handler(new Request(`https://local/business-ai/${path}`,{method:'POST',headers:{'x-telegram-bot-api-secret-token':secret},body:JSON.stringify(body)}));
 return {deps,req,saved};
}
describe('business-ai channel HTTP',()=>{
 it('TG-02 rejects invalid webhook before any action',async()=>{const {deps,req}=setup();expect((await req(update,'bad')).status).toBe(401);expect(deps.run).not.toHaveBeenCalled();});
 it('TG-02 ignores group messages and mismatched identity',async()=>{const {deps,req}=setup();await req({...update,message:{...update.message,chat:{type:'group',id:123}}});await req({...update,message:{...update.message,from:{id:999}}});expect(deps.run).not.toHaveBeenCalled();});
 it('TG-03 uses the bound actor, not identity fields in the body',async()=>{const {deps,req}=setup();expect((await req({...update,actor_id:'attacker',workspace_id:'other'})).status).toBe(200);expect(deps.run).toHaveBeenCalledWith(actor,'telegram:42','Crie projeto Film',undefined);});
 it('TG-04 reuses completed run after delivery retry without repeating mutations',async()=>{const {deps,req}=setup();vi.mocked(deps.send).mockRejectedValueOnce(new Error('offline'));expect((await req()).status).toBe(500);expect((await req()).status).toBe(200);await req();expect(deps.run).toHaveBeenCalledTimes(1);expect(deps.send).toHaveBeenCalledTimes(2);});
 it('TG-05 refuses revoked or no-longer-admin senders',async()=>{const {deps,req}=setup();deps.resolveSender=async()=>null;await req();deps.resolveSender=async()=>actor;deps.isAdmin=async()=>false;await req();expect(deps.run).not.toHaveBeenCalled();});
 it('TG-01 pairs a single-use code without passing it to the model',async()=>{const {deps,req}=setup();deps.consumePair=vi.fn(async()=>({}));await req({...update,message:{...update.message,text:'/start '+ 'a'.repeat(32)}});expect(deps.consumePair).toHaveBeenCalledWith('a'.repeat(32),'123','123');expect(deps.run).not.toHaveBeenCalled();});
 it('AUTO-05 persists partial failure and does not replay failed run',async()=>{const {deps,req,saved}=setup();deps.run=vi.fn(async()=>{throw new Error('timeout');});await req();expect(saved.get('telegram:42')?.text).toContain('timeout');await req();expect(deps.run).toHaveBeenCalledTimes(1);});
 it('refuses concurrent actor execution',async()=>{const {deps,req}=setup();deps.claim=async()=>({id:'busy',kind:'busy'});expect((await req()).status).toBe(503);expect(deps.run).not.toHaveBeenCalled();});
 it('UI-01 validates app auth and request id',async()=>{const {deps,req}=setup();expect((await req({action:'chat',input:'oi',request_id:'short'},'','')).status).toBe(400);deps.authenticate=async()=>null;expect((await req({action:'status'},'','')).status).toBe(401);expect(deps.run).not.toHaveBeenCalled();});
 it('UI-02 exposes status, pairing and revoke through app auth',async()=>{const {deps,req}=setup();deps.revoke=vi.fn(async()=>{});expect(await (await req({action:'status'},'','')).json()).toEqual({runs:[]});expect(await (await req({action:'pair'},'','')).json()).toEqual({code:'pair'});await req({action:'revoke'},'','');expect(deps.revoke).toHaveBeenCalledWith(expect.any(Request),actor);});
 it('chunks long replies and preserves Unicode',()=>{const text='a'.repeat(3499)+'😀fim';const chunks=telegramChunks(text);expect(chunks.join('')).toBe(text);expect(chunks.every(c=>Array.from(c).length<=3500)).toBe(true);});
 it('REL-06: a run with no failures finishes not failed',async()=>{
   const {deps,req}=setup();const finish=vi.fn(async()=>{});deps.finish=finish;
   deps.run=vi.fn(async()=>runResult('Projeto Film criado.',[action('c1',true)]));
   await req();
   expect(finish).toHaveBeenCalledWith('telegram:42','Projeto Film criado.',false);
 });
 it('REL-06: failure then success finishes not failed and keeps the model answer (task case)',async()=>{
   const {deps,req}=setup();const finish=vi.fn(async()=>{});deps.finish=finish;
   deps.run=vi.fn(async()=>runResult('Tarefa criada para Mateus.',[action('c1',false),action('c2',true,{record:{id:'t1'}})]));
   await req();
   expect(finish).toHaveBeenCalledWith('telegram:42','Tarefa criada para Mateus.',false);
 });
 it('REL-07: success then failure finishes as failed',async()=>{
   const {deps,req}=setup();const finish=vi.fn(async()=>{});deps.finish=finish;
   deps.run=vi.fn(async()=>runResult('A execucao registrou falhas. Consulte os resultados antes de repetir.\n\n'+refusal,[action('c1',true),action('c2',false)]));
   await req();
   expect(finish).toHaveBeenCalledWith('telegram:42',expect.stringContaining('A execucao registrou falhas.'),true);
 });
 it('REL-07: failure then nothing finishes as failed',async()=>{
   const {deps,req}=setup();const finish=vi.fn(async()=>{});deps.finish=finish;
   deps.run=vi.fn(async()=>runResult('A execucao registrou falhas. Consulte os resultados antes de repetir.\n\n'+refusal,[action('c1',false)]));
   await req();
   expect(finish).toHaveBeenCalledWith('telegram:42',expect.stringContaining('A execucao registrou falhas.'),true);
 });
 it('REL-07: a run with no tool calls at all finishes not failed',async()=>{
   const {deps,req}=setup();const finish=vi.fn(async()=>{});deps.finish=finish;
   deps.run=vi.fn(async()=>runResult('Ola! Como posso ajudar?',[]));
   await req();
   expect(finish).toHaveBeenCalledWith('telegram:42','Ola! Como posso ajudar?',false);
 });
 it('REL-07: a limited run finishes as failed even when its actions succeeded',async()=>{
   const {deps,req}=setup();const finish=vi.fn(async()=>{});deps.finish=finish;
   deps.run=vi.fn(async()=>runResult('Limite de operacoes atingido.',[action('c1',true)],true));
   await req();
   expect(finish).toHaveBeenCalledWith('telegram:42','Limite de operacoes atingido.',true);
 });
});
