import { describe, expect, it, vi } from 'vitest';
import { runAgent } from './agent';
import { buildProviderRequest, completeProvider, providerUsage } from './provider';
describe('business runtime routing',()=>{
 it('DAY-01: daily result is fetched before generation and used without invented pendencias resource',async()=>{
  const execute=vi.fn(async()=>({ok:true,date:'2026-12-03',total:1,records:[{resource:'project_tasks',title:'Entregar filme'}]}));
  const complete=vi.fn(async(turns)=>({text:`Pendente: ${JSON.parse(turns.at(-1).content).records[0].title}`,calls:[]}));
  const result=await runAgent('Quais pendencias do dia',[],{execute,complete,initialCalls:[{id:'preflight',name:'business',arguments:{operation:'daily_pending'}}]});
  expect(result.text).toBe('Pendente: Entregar filme');expect(result.actions[0].call.arguments).toEqual({operation:'daily_pending'});
  expect(execute).toHaveBeenCalledTimes(1);expect(complete.mock.invocationCallOrder[0]).toBeGreaterThan(execute.mock.invocationCallOrder[0]);
 });
 it('DAY-05: preflight failure stays visible and prevents generation or unknown-outcome retry',async()=>{
  const complete=vi.fn();const result=await runAgent('Pendencias do dia',[],{execute:async()=>({ok:false,error:'Sem acesso'}),complete,initialCalls:[{id:'initial',name:'business',arguments:{operation:'daily_pending'}}]});
  expect(result.text).toContain('Sem acesso');expect(result.actions[0].result.ok).toBe(false);expect(complete).not.toHaveBeenCalled();
 });
 it('DAY-01/ROT-04: actual catalog constrains names and simple conversations omit tool catalog cost',()=>{
  const full=buildProviderRequest({provider:'openai',key:'secret',model:'gpt-4o-mini',maxOutputTokens:2048,resources:{project_tasks:'Tarefas',projects:'Projetos'}},[]);
  expect(full.body.tools?.[0].function.parameters.properties.resource).toMatchObject({enum:['project_tasks','projects']});
  expect(full.body.messages[0].content).toContain('Catalogo real');expect(full.body.max_completion_tokens).toBe(2048);
  const simple=buildProviderRequest({provider:'openai',key:'secret',model:'gpt-4.1-nano',maxOutputTokens:768,conversationalOnly:true},[]);
  expect(simple.body.tools).toBeUndefined();expect(simple.body.max_completion_tokens).toBe(768);
 });
 it('ROT-04: native GPT-5 uses bounded reasoning and actual returned token counts',async()=>{
  const request=buildProviderRequest({provider:'openai',key:'secret',model:'gpt-5-mini',maxOutputTokens:4096},[]);
  expect(request.body).toMatchObject({model:'gpt-5-mini',max_completion_tokens:4096,reasoning_effort:'low'});
  const tracked=vi.fn();const result=await completeProvider({provider:'openai',key:'secret',model:'gpt-5-mini'},[],async()=>new Response(JSON.stringify({choices:[{message:{content:'Analise'}}],usage:{prompt_tokens:120,completion_tokens:32,total_tokens:152}})),tracked);
  expect(result.usage).toEqual({input_tokens:120,output_tokens:32,total_tokens:152});expect(tracked).toHaveBeenCalledWith(result.usage);
  expect(providerUsage({usage:{input_tokens:0,output_tokens:5}})).toEqual({input_tokens:0,output_tokens:5,total_tokens:5});
  expect(providerUsage({})).toEqual({input_tokens:null,output_tokens:null,total_tokens:null});
 });
 it('ROT-04/DAY-05: exhausted output records returned usage before refusing a success claim',async()=>{
  const tracked=vi.fn();await expect(completeProvider({provider:'openai',key:'secret',model:'gpt-5-mini'},[],async()=>new Response(JSON.stringify({choices:[{finish_reason:'length',message:{content:''}}],usage:{prompt_tokens:10,completion_tokens:100,total_tokens:110}})),tracked)).rejects.toThrow('limite de saida');
  expect(tracked).toHaveBeenCalledWith({input_tokens:10,output_tokens:100,total_tokens:110});
 });
});
