import { describe, expect, it, vi } from 'vitest';
import { runAgent, BUSINESS_SYSTEM, BUSINESS_TOOL, type ToolCall, type Turn } from './agent';
import { buildProviderRequest, completeProvider, parseProviderResponse } from './provider';
const call: ToolCall = {id:'c1',name:'business',arguments:{operation:'create',resource:'projects',data:{project:'Film'}}};
describe('business-ai agent tool execution', () => {
 it('requires clarification or further lookup for ambiguous record names',()=>{
   expect(BUSINESS_SYSTEM).toContain('Se houver nomes ambiguos, consulte mais dados ou pergunte ao gestor.');
 });
 it('SEC-01: system prompt discloses verified core fields and the equality-only filter rule',()=>{
   for(const fields of [
     'time_blocks(id,title,date,start_time,end_time,type,completed,color)',
     'clients(id,name,company_name,email,phone,is_active)',
     'projects(id,project,task,status,priority,deadline,client_name,company_name,is_corporate)',
     'project_tasks(id,project_id,title,status,priority,deadline,assigned_to)',
     'pj_contas_pagar(id,descricao,fornecedor,valor,data_vencimento,data_pagamento,status,forma_pagamento)',
     'pj_caixa_transacoes(id,tipo,descricao,valor,data,forma_pagamento,origem_destino)',
     'editorial_calendar_items(id,title,due_date,status,platform,assigned_to,project_id)',
     'collaborator_appointments(id,title,date,start_time,end_time,status,member_user_id)',
     'prospects(id,client_name,company_name,status,prospection_date,estimated_value,project_type)',
   ]) expect(BUSINESS_SYSTEM).toContain(fields);
   expect(BUSINESS_SYSTEM).toContain('nunca chame list sem filtro quando houver periodo citado');
   expect(BUSINESS_SYSTEM).toContain('filters aceita so igualdade, sem intervalo e sem trecho do texto');
   expect(BUSINESS_SYSTEM).toContain('estreite por date, start_time ou due_date');
 });
 it('SEC-04: business tool exposes caixa_summary with the contracted payload and response',()=>{
   const operation=BUSINESS_TOOL.parameters.properties.operation;
   expect(operation.enum).toContain('caixa_summary');
   expect(operation.description).toContain('caixa_summary');
   expect(operation.description).toContain('{date:YYYY-MM-DD}');
   expect(operation.description).toContain('{from:YYYY-MM-DD,to:YYYY-MM-DD}');
   expect(operation.description).toContain('count_entradas');
   expect(operation.description).toContain('truncated');
 });
 it('queries ambiguous names and returns clarification without choosing or changing a record',async()=>{
   const lookup:ToolCall={id:'lookup',name:'business',arguments:{operation:'list',resource:'clients',filters:{name:'Joao'}}};
   const execute=vi.fn(async()=>({ok:true,records:[{id:'client-a',name:'Joao',email:'a@example.com'},{id:'client-b',name:'Joao',email:'b@example.com'}]}));
   const complete=vi.fn(async(turns:Turn[])=>{
     const last=turns.at(-1)!;
     if(last.role!=='tool') return {text:'',calls:[lookup]};
     const records=JSON.parse(last.content).records as {id:string;email:string}[];
     return {text:`Encontrei ${records.length} clientes Joao (${records.map(record=>record.email).join(', ')}). Qual deles deseja alterar?`,calls:[]};
   });
   const result=await runAgent('Altere o cliente Joao',[],{complete,execute});
   expect(result.text).toBe('Encontrei 2 clientes Joao (a@example.com, b@example.com). Qual deles deseja alterar?');
   expect(result.actions.map(action=>action.call.arguments.operation)).toEqual(['list']);
   expect(execute.mock.calls).toHaveLength(1);
 });
 it('AUTO-04 gives persisted outcomes to the model before answering', async () => {
   const complete = vi.fn().mockResolvedValueOnce({text:'',calls:[call]}).mockResolvedValueOnce({text:'Projeto Film criado.',calls:[]});
   const result = await runAgent('Crie Film',[],{complete,execute:async()=>({ok:true,record:{id:'p1',project:'Film'}})});
   expect(result.text).toBe('Projeto Film criado.');
   expect(JSON.parse((complete.mock.calls[1][0] as Turn[]).find(t=>t.role==='tool')!.content)).toEqual({ok:true,record:{id:'p1',project:'Film'}});
   expect(result.actions[0].result.ok).toBe(true);
 });
 it('AUTO-05 includes actual failure even if the model claims success', async () => {
   const complete=vi.fn().mockResolvedValueOnce({text:'',calls:[call]}).mockResolvedValueOnce({text:'Feito',calls:[]});
   const result=await runAgent('Crie',[],{complete,execute:async()=>({ok:false,error:'Campo obrigatorio ausente'})});
   expect(result.text).toContain('Campo obrigatorio ausente');expect(result.actions[0].result.ok).toBe(false);
 });
 it('stops at tool budget without starting the oversized batch', async () => {
   const execute=vi.fn();const result=await runAgent('Crie',[],{complete:async()=>({text:'',calls:[call, {...call,id:'c2'}]}),execute},2,1);
   expect(result.limited).toBe(true);expect(execute).not.toHaveBeenCalled();
 });
 it('stops new actions once its execution deadline has elapsed',async()=>{
   let clock=0;const execute=vi.fn();const result=await runAgent('Crie',[],{complete:async()=>{clock=80000;return {text:'',calls:[call]};},execute},10,40,()=>clock);
   expect(result.limited).toBe(true);expect(execute).not.toHaveBeenCalled();
 });
 it('stops after unknown transport outcome instead of retrying writes', async () => {
   const complete=vi.fn().mockResolvedValue({text:'',calls:[call]});
   await expect(runAgent('Crie',[],{complete,execute:async()=>{throw new Error('timeout');}})).rejects.toThrow('timeout');
   expect(complete).toHaveBeenCalledTimes(1);
 });
 it('rejects unknown tools without executing them', async()=>{
   const execute=vi.fn();const complete=vi.fn().mockResolvedValueOnce({text:'',calls:[{...call,name:'sql'}]}).mockResolvedValueOnce({text:'Falha',calls:[]});
   const result=await runAgent('Apague',[],{complete,execute});expect(execute).not.toHaveBeenCalled();expect(result.text).toContain('Ferramenta desconhecida');
 });
 it('accepts native Anthropic tool_use and combines tool_result messages',()=>{
   expect(parseProviderResponse('anthropic',{content:[{type:'tool_use',id:'a',name:'business',input:{operation:'catalog'}}]}).calls[0].arguments).toEqual({operation:'catalog'});
   const req=buildProviderRequest({provider:'anthropic',key:'secret',model:'anthropic/claude-model'},[{role:'user',content:'oi'},{role:'assistant',content:'',calls:[call]},{role:'tool',content:'{"ok":true}',callId:'c1'}]);
   expect(req.url).toBe('https://api.anthropic.com/v1/messages');expect(req.body.model).toBe('claude-model');expect(req.body.messages.at(-1)?.content).toEqual([{type:'tool_result',tool_use_id:'c1',content:'{"ok":true}'}]);
 });
 it('accepts OpenAI-compatible native tool calls and rejects malformed arguments',()=>{
   expect(parseProviderResponse('openai',{choices:[{message:{tool_calls:[{id:'a',function:{name:'business',arguments:'{"operation":"list"}'}}]}}]}).calls[0].arguments.operation).toBe('list');
   expect(()=>parseProviderResponse('google',{choices:[{message:{tool_calls:[{id:'a',function:{name:'business',arguments:'broken'}}]}}]})).toThrow();
 });
 it('AUTO-05 throws HTTP provider errors and does not expose credentials',async()=>{
   await expect(completeProvider({provider:'openai',key:'sensitive',model:'gpt-model'},[],async()=>new Response('secret',{status:429}))).rejects.toThrow('HTTP 429');
 });
 it('SEC-06: keeps a full twelve-run history instead of truncating it to twelve turns',async()=>{
   const history:Turn[]=[];
   for(let i=0;i<12;i++){history.push({role:'user',content:`pedido ${i}`},{role:'assistant',content:`resposta ${i}`});}
   const complete=vi.fn(async()=>({text:'ok',calls:[]}));
   await runAgent('Novo pedido',history,{complete,execute:vi.fn()});
   const turns=vi.mocked(complete).mock.calls[0][0];
   expect(turns).toHaveLength(25);
   expect(turns[0]).toMatchObject({role:'user',content:'pedido 0'});
   expect(turns[23]).toMatchObject({role:'assistant',content:'resposta 11'});
 });
});
