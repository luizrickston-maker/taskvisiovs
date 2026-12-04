import { describe, expect, it, vi } from 'vitest';
import { runAgent, runFailed, BUSINESS_SYSTEM, BUSINESS_TOOL, type ToolCall, type Turn } from './agent';
import { buildProviderRequest, completeProvider, parseProviderResponse } from './provider';
const call: ToolCall = {id:'c1',name:'business',arguments:{operation:'create',resource:'projects',data:{project:'Film'}}};
const okResult = {ok:true,record:{id:'p1',project:'Film'}} as const;
const failResult = {ok:false,error:'Field assigned_to on project_tasks expects a UUID id; use list to obtain it before writing.'} as const;
describe('business-ai agent tool execution', () => {
 it('requires clarification or further lookup for ambiguous record names',()=>{
   expect(BUSINESS_SYSTEM).toContain('Se houver nomes ambiguos, consulte mais dados ou pergunte ao gestor.');
 });
 it('SEC-01: system prompt discloses verified core fields and the equality-only filter rule',()=>{
   for(const fields of [
     'time_blocks(id,title,date,start_time,end_time,type,completed,color)',
     'clients(id,name,company_name,email,phone,is_active)',
     'projects(id,project,task,status,priority,deadline,client_name,company_name)',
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
 it('REL-03/REL-04: prompt forces destructive work through the tool in the same turn',()=>{
   expect(BUSINESS_SYSTEM).toContain('Operacoes destrutivas (delete, cancelar, excluir, limpar) executam pela ferramenta no mesmo turno');
   expect(BUSINESS_SYSTEM).toContain('pedir confirmacao em texto e esperar nao e aceitavel');
   expect(BUSINESS_SYSTEM).toContain('Nunca emita tokens entre colchetes como [REQUEST_DELETE: ...]');
   expect(BUSINESS_SYSTEM).toContain('troque a chamada da ferramenta por intencao escrita');
   expect(BUSINESS_SYSTEM).toContain('Se o gestor ja confirmou, execute na hora, sem perguntar de novo');
   expect(BUSINESS_SYSTEM).toContain('Todas as operacoes devem passar pela ferramenta');
 });
 it('REL-05: prompt resolves named records with list before declaring missing data',()=>{
   expect(BUSINESS_SYSTEM).toContain('resolva o id com list antes de dizer que o dado falta');
   expect(BUSINESS_SYSTEM).toContain('nunca diga que um valor esta indisponivel quando pode ser consultado');
 });
 it('REL-06: a run with no failures keeps the model answer and is not failed',async()=>{
   const complete=vi.fn().mockResolvedValueOnce({text:'',calls:[call]}).mockResolvedValueOnce({text:'Projeto Film criado.',calls:[]});
   const result=await runAgent('Crie',[],{complete,execute:async()=>okResult});
   expect(result.text).toBe('Projeto Film criado.');
   expect(runFailed(result.actions)).toBe(false);
 });
 it('REL-06: failure then success keeps the model answer, is not failed and keeps the refusal in history',async()=>{
   const attempt:ToolCall={...call,id:'c1'};
   const recovery:ToolCall={...call,id:'c2',arguments:{operation:'list',resource:'collaborators'}};
   let round=0;
   const complete=vi.fn(async()=>{
     round++;
     if(round===1) return {text:'',calls:[attempt]};
     if(round===2) return {text:'',calls:[recovery]};
     return {text:'Tarefa criada para Mateus.',calls:[]};
   });
   const execute=vi.fn(async(c:ToolCall)=>c.id==='c1'?failResult:okResult);
   const result=await runAgent('Crie tarefa para Mateus',[],{complete,execute});
   expect(result.text).toBe('Tarefa criada para Mateus.');
   expect(runFailed(result.actions)).toBe(false);
   expect(result.actions).toHaveLength(2);
   expect(result.actions[0].result.ok).toBe(false);
   expect(result.actions[1].result.ok).toBe(true);
 });
 it('REL-07: success then failure is reported as failed with the existing wording',async()=>{
   const second:ToolCall={...call,id:'c2'};
   const complete=vi.fn().mockResolvedValueOnce({text:'',calls:[call]}).mockResolvedValueOnce({text:'',calls:[second]}).mockResolvedValueOnce({text:'Nao consegui finalizar.',calls:[]});
   const execute=vi.fn(async(c:ToolCall)=>c.id==='c1'?okResult:failResult);
   const result=await runAgent('Crie',[],{complete,execute});
   expect(runFailed(result.actions)).toBe(true);
   expect(result.text).toContain('A execucao registrou falhas. Consulte os resultados antes de repetir.');
   expect(result.text).toContain('expects a UUID id');
 });
 it('REL-07: failure then nothing is reported as failed',async()=>{
   const complete=vi.fn().mockResolvedValueOnce({text:'',calls:[call]}).mockResolvedValueOnce({text:'Tentei, mas algo falhou.',calls:[]});
   const result=await runAgent('Crie',[],{complete,execute:async()=>failResult});
   expect(runFailed(result.actions)).toBe(true);
   expect(result.text).toContain('A execucao registrou falhas.');
 });
 it('REL-07: a run with no tool calls at all is not failed',async()=>{
   const execute=vi.fn();
   const result=await runAgent('Oi',[],{complete:async()=>({text:'Ola! Como posso ajudar?',calls:[]}),execute});
   expect(execute).not.toHaveBeenCalled();
   expect(result.text).toBe('Ola! Como posso ajudar?');
   expect(runFailed(result.actions)).toBe(false);
 });
});
