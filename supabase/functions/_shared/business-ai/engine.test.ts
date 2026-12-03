import { describe, expect, it, vi } from 'vitest';
import { runConfiguredBusiness, type EngineDeps, type ModelTrace } from './engine';
import type { RoutingAgent } from './routing';
const agent:RoutingAgent={id:'operator',user_id:'owner',is_active:true,is_default:true,routing_enabled:true,model_name:'google/gemini-3-flash-preview',model_name_simple:'openai/gpt-4.1-nano',model_name_standard:'openai/gpt-4o-mini',model_name_complex:'openai/gpt-5-mini',api_key_id:'primary'};
function dependencies(){
 const snapshots:ModelTrace[][]=[];
 const deps:EngineDeps={configuration:{agent:vi.fn(async()=>agent),key:vi.fn(async()=>({id:'primary',user_id:'owner',is_active:true,provider:'openai',api_key:'private-key'}))},catalog:vi.fn(async()=>({project_tasks:'Tarefas'})),execute:vi.fn(async()=>({ok:true,total:1,records:[{title:'Entregar filme'}]})),persistTrace:vi.fn(async value=>{snapshots.push(value);}),fetcher:vi.fn(async()=>new Response(JSON.stringify({choices:[{message:{content:'Resposta real'}}],usage:{prompt_tokens:11,completion_tokens:7,total_tokens:18}})))};
 return {deps,snapshots};
}
describe('shared configured business executor',()=>{
 it.each([
  ['Bom dia','gpt-4.1-nano','simple','Saudação ou confirmação curta, sem operação empresarial.'],
  ['Quais pendências do dia','gpt-4o-mini','standard','Consulta ou operação empresarial direta.'],
  ['Analise e planeje a semana','gpt-5-mini','complex','Análise, planejamento ou pedido com múltiplas etapas.']
 ])('ROT-03/04: executes %s with real selected model and safe persisted usage',async(input,model,tier,reason)=>{
  const {deps,snapshots}=dependencies();const result=await runConfiguredBusiness('owner',input,[],deps);
  expect(result.text).toBe('Resposta real');
  const body=JSON.parse(String(vi.mocked(deps.fetcher!).mock.calls[0][1]!.body));expect(body.model).toBe(model);
  expect(snapshots.at(-1)?.[0]).toMatchObject({agent_id:'operator',provider:'openai',model,tier,reason,status:'completed',input_tokens:11,output_tokens:7,total_tokens:18});
  expect(JSON.stringify(snapshots)).not.toContain('private-key');expect(deps.fetcher).toHaveBeenCalledTimes(1);
  if(tier==='simple'){expect(deps.catalog).not.toHaveBeenCalled();expect(body.tools).toBeUndefined();}
  if(input.includes('pendências'))expect(result.actions[0].call.arguments).toEqual({operation:'daily_pending'});
 });
 it('SEC-04: preloads caixa_summary as the initial call for a cash question',async()=>{
  const {deps}=dependencies();const result=await runConfiguredBusiness('owner','Como está o caixa hoje',[],deps);
  expect(result.actions[0].call.arguments).toEqual({operation:'caixa_summary'});
  expect(deps.execute).toHaveBeenCalledTimes(1);
  expect(vi.mocked(deps.execute).mock.calls[0][0].arguments).toEqual({operation:'caixa_summary'});
 });
 it('SEC-04: greeting path still attaches no tools and preloads nothing',async()=>{
  const {deps}=dependencies();const result=await runConfiguredBusiness('owner','Bom dia',[],deps);
  expect(result.text).toBe('Resposta real');
  expect(deps.execute).not.toHaveBeenCalled();
  expect(deps.catalog).not.toHaveBeenCalled();
 });
 it('SEC-04: daily pending keeps its own preload when the input is only about today\'s pendências',async()=>{
  const {deps}=dependencies();await runConfiguredBusiness('owner','Quais pendências do dia',[],deps);
  expect(vi.mocked(deps.execute).mock.calls.map(([call])=>call.arguments)).toEqual([{operation:'daily_pending'}]);
 });
 it('ROT-03: explicit app agent passes through the same configuration resolver as Telegram default',async()=>{
  const {deps}=dependencies();await runConfiguredBusiness('owner','Bom dia',[],deps,'operator');
  expect(deps.configuration.agent).toHaveBeenCalledWith('owner','operator');
 });
 it('ROT-04: provider refusal records attempted model with unknown usage without retrying writes',async()=>{
  const {deps,snapshots}=dependencies();deps.fetcher=vi.fn(async()=>new Response('private body',{status:429}));
  await expect(runConfiguredBusiness('owner','Crie uma tarefa',[],deps)).rejects.toThrow('HTTP 429');
  expect(snapshots.at(-1)?.[0]).toMatchObject({model:'gpt-4o-mini',status:'failed',input_tokens:null,output_tokens:null});expect(deps.execute).not.toHaveBeenCalled();
 });
 it('ROT-02/04: bad configured provider/model is refused before spending provider tokens',async()=>{
  const {deps}=dependencies();deps.configuration.agent=vi.fn(async()=>({...agent,model_name_simple:'openai/o1-preview'}));
  await expect(runConfiguredBusiness('owner','Bom dia',[],deps)).rejects.toThrow('desativado');expect(deps.fetcher).not.toHaveBeenCalled();expect(deps.persistTrace).not.toHaveBeenCalled();
 });
});
