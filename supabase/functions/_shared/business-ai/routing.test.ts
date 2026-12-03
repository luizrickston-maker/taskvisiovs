import { describe, expect, it, vi } from 'vitest';
import { classifyTask, isCaixaRequest, isDailyPendingRequest, modelConfigurationError, resolveRouting, type RoutingAgent, type RoutingStore } from './routing';
const agent:RoutingAgent={id:'agent',user_id:'owner',is_active:true,is_default:true,routing_enabled:true,model_name:'openai/gpt-4o-mini',model_name_simple:'openai/gpt-4.1-nano',model_name_standard:'openai/gpt-4o-mini',model_name_complex:'openai/gpt-5-mini',api_key_id:'primary'};
const store=():RoutingStore=>({agent:vi.fn(async()=>agent),key:vi.fn(async()=>({id:'primary',user_id:'owner',is_active:true,provider:'openai',api_key:'private-key'}))});
describe('business AI rotation',()=>{
  it.each([['Bom dia!','simple'],['Obrigado','simple'],['Quais pendências do dia?','standard'],['Crie uma tarefa para o cliente','standard'],['Bom dia, analise os gargalos e planeje a semana','complex'],['Compare os custos dos projetos','complex'],['Crie um plano para o próximo trimestre','complex'],['Monte um plano de projeto','complex'],['Crie um projeto e adicione três tarefas','complex'],['Qual o plano de serviço do cliente?','standard']])('ROT-01: %s selects %s',(input,tier)=>expect(classifyTask(input).tier).toBe(tier));
  it('ROT-01: referential follow-up keeps complex context, pure thanks remains simple',()=>{
    expect(classifyTask('Continue','Analise e planeje a semana').tier).toBe('complex');
    expect(classifyTask('Obrigado','Analise e planeje a semana').tier).toBe('simple');
    expect(classifyTask('Ok','Analise e planeje a semana').tier).toBe('complex');
    expect(classifyTask('Crie um projeto e depois delegue as tarefas').tier).toBe('complex');
  });
  it.each([
    ['Bom dia','gpt-4.1-nano','simple',768,'Saudação ou confirmação curta, sem operação empresarial.'],
    ['Quais pendências do dia','gpt-4o-mini','standard',2048,'Consulta ou operação empresarial direta.'],
    ['Planeje a semana','gpt-5-mini','complex',4096,'Análise, planejamento ou pedido com múltiplas etapas.']
  ])('ROT-02/04: %s uses selected model and same principal key',async(input,model,tier,cap,reason)=>{
    const repository=store();const result=await resolveRouting('owner',input,'',repository);
    expect(result.config).toMatchObject({provider:'openai',key:'private-key',model,maxOutputTokens:cap});
    expect(result.audit).toMatchObject({agent_id:'agent',model,tier,max_output_tokens:cap});
    expect(result.audit.reason).toBe(reason);
    expect(JSON.stringify(result.audit)).not.toContain('private-key');expect(repository.key).toHaveBeenCalledWith('owner','primary');
  });
  it('ROT-04: output never exceeds the agent max_tokens ceiling or its tier budget',async()=>{
    const repository=store();repository.agent=vi.fn(async()=>({...agent,max_tokens:512}));
    const bounded=await resolveRouting('owner','Planeje a semana','',repository);
    expect(bounded.config.maxOutputTokens).toBe(512);
    expect(bounded.audit.max_output_tokens).toBe(512);
    expect((await resolveRouting('owner','Bom dia','',repository)).config.maxOutputTokens).toBe(512);
    repository.agent=vi.fn(async()=>({...agent,max_tokens:8192}));
    expect((await resolveRouting('owner','Planeje a semana','',repository)).config.maxOutputTokens).toBe(4096);
  });
  it('ROT-02: explicit tier key is used and inactive/foreign keys do not fall back',async()=>{
    const repository=store();repository.agent=vi.fn(async()=>({...agent,api_key_id_simple:'tier'}));
    repository.key=vi.fn(async()=>({id:'tier',user_id:'owner',is_active:true,provider:'openai',api_key:'tier-key'}));
    expect((await resolveRouting('owner','Oi','',repository)).config.key).toBe('tier-key');
    repository.key=vi.fn(async()=>({id:'tier',user_id:'someone-else',is_active:true,provider:'openai',api_key:'foreign'}));
    await expect(resolveRouting('owner','Oi','',repository)).rejects.toThrow('não está ativa');
    repository.key=vi.fn(async()=>null);await expect(resolveRouting('owner','Oi','',repository)).rejects.toThrow('não está ativa');
  });
  it('ROT-02: disabled routing uses principal model and rejects retired/mismatched models',async()=>{
    const repository=store();repository.agent=vi.fn(async()=>({...agent,routing_enabled:false,model_name:'openai/gpt-4o'}));
    expect((await resolveRouting('owner','Oi','',repository)).config.model).toBe('gpt-4o');
    expect(modelConfigurationError('openai','openai/o1-preview')).toContain('desativado');
    expect(modelConfigurationError('openai','google/gemini-3-flash-preview')).toContain('não corresponde');
    expect(modelConfigurationError('openrouter','google/gemini-3-flash-preview')).toBeNull();
  });
  it('ROT-03: missing default is visible, explicit selection and ownership are enforced',async()=>{
    const repository=store();repository.agent=vi.fn(async()=>null);
    expect((await resolveRouting('owner','Oi','',repository)).audit).toMatchObject({agent_id:null,routing_enabled:false,model:'gpt-4o-mini'});
    await expect(resolveRouting('owner','Oi','',repository,'missing')).rejects.toThrow('Agente não encontrado');
    repository.agent=vi.fn(async()=>({...agent,user_id:'foreign'}));await expect(resolveRouting('owner','Oi','',repository)).rejects.toThrow('fora da sua conta');
  });
  it('DAY-01: daily intent includes accents and excludes unrelated or mutation requests',()=>{
    expect(isDailyPendingRequest('Quais pendências do dia?')).toBe(true);expect(isDailyPendingRequest('O que tenho hoje?')).toBe(true);
    expect(isDailyPendingRequest('Bom dia')).toBe(false);expect(isDailyPendingRequest('Quais pendências amanhã?')).toBe(false);expect(isDailyPendingRequest('Conclua as tarefas de hoje')).toBe(false);
  });
  it('SEC-04: caixa intent fires on cash questions and stays silent on greetings or unrelated asks',()=>{
    expect(isCaixaRequest('Como está o caixa hoje')).toBe(true);
    expect(isCaixaRequest('qual o meu saldo')).toBe(true);
    expect(isCaixaRequest('resumo de movimentação do caixa')).toBe(true);
    expect(isCaixaRequest('me mostra o caixa')).toBe(true);
    expect(isCaixaRequest('fecha o caixa')).toBe(true);
    expect(isCaixaRequest('saldo')).toBe(true);
    expect(isCaixaRequest('Bom dia')).toBe(false);
    expect(isCaixaRequest('Crie uma tarefa para o cliente')).toBe(false);
    expect(isCaixaRequest('Liste os clientes ativos')).toBe(false);
    expect(isCaixaRequest('Pague a conta do caixa')).toBe(false);
    expect(isCaixaRequest('excluir o caixa de hoje')).toBe(false);
    expect(isCaixaRequest('pagar a conta do caixa hoje')).toBe(false);
    expect(isCaixaRequest('transferir saldo para o caixa hoje')).toBe(false);
    expect(isCaixaRequest('caixa')).toBe(false);
    expect(isCaixaRequest('movimentacao de ontem')).toBe(false);
    expect(isDailyPendingRequest('Como está o caixa hoje')).toBe(false);
  });
});
