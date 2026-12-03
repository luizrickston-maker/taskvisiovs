import { BUSINESS_SYSTEM, BUSINESS_TOOL, type ToolCall, type Turn } from './agent.ts';

export interface ProviderConfig { provider: string; key: string; model: string; prompt?: string; temperature?: number; maxOutputTokens?: number; timeoutMs?: number; resources?: Record<string,string>; conversationalOnly?: boolean }
export interface TokenUsage { input_tokens: number|null; output_tokens: number|null; total_tokens: number|null }
interface ProviderBlock {type:string;text?:string;id?:string;name?:string;input?:Record<string,unknown>}
interface ProviderPayload {content?:ProviderBlock[];choices?:{message?:{content?:string;tool_calls?:{id:string;function:{name:string;arguments:string}}[]}}[]}
export function buildProviderRequest(config: ProviderConfig, turns: Turn[]) {
  const provider = config.provider.toLowerCase();
  const native = provider !== 'openrouter';
  const model = native && config.model.includes('/') ? config.model.slice(config.model.indexOf('/') + 1) : config.model;
  const headers:Record<string,string>=provider==='anthropic'?{'x-api-key':config.key,'anthropic-version':'2023-06-01','Content-Type':'application/json'}:{Authorization:`Bearer ${config.key}`,'Content-Type':'application/json'};
  const tool=config.resources ? {...BUSINESS_TOOL,parameters:{...BUSINESS_TOOL.parameters,properties:{...BUSINESS_TOOL.parameters.properties,resource:{...BUSINESS_TOOL.parameters.properties.resource,enum:Object.keys(config.resources)}}}} : BUSINESS_TOOL;
  const system = `${config.prompt || ''}\n\n${BUSINESS_SYSTEM}\n${config.resources ? 'Catalogo real de recursos (somente estes nomes): '+JSON.stringify(config.resources) : ''}\nData atual: ${new Intl.DateTimeFormat('en-CA', { timeZone:'America/Sao_Paulo', year:'numeric',month:'2-digit',day:'2-digit' }).format(new Date())}`;
  const maxTokens=config.maxOutputTokens ?? 4096;
  if (provider === 'anthropic') {
    const messages: { role:string; content:unknown[] }[] = [];
    for (const turn of turns) {
      const role = turn.role === 'assistant' ? 'assistant' : 'user';
      const content: unknown[] = turn.role === 'tool'
        ? [{ type:'tool_result',tool_use_id:turn.callId,content:turn.content }]
        : [...(turn.content ? [{ type:'text',text:turn.content }] : []), ...(turn.calls || []).map(c => ({type:'tool_use',id:c.id,name:c.name,input:c.arguments}))];
      if (messages.at(-1)?.role === role) messages.at(-1)!.content.push(...content);
      else messages.push({role,content});
    }
    return { url:'https://api.anthropic.com/v1/messages', headers, body:{model,system,messages,max_tokens:maxTokens,...(config.conversationalOnly?{}:{tools:[{name:tool.name,description:tool.description,input_schema:tool.parameters}]})} };
  }
  const urls: Record<string,string> = { openai:'https://api.openai.com/v1/chat/completions',google:'https://generativelanguage.googleapis.com/v1beta/openai/chat/completions',gemini:'https://generativelanguage.googleapis.com/v1beta/openai/chat/completions',openrouter:'https://openrouter.ai/api/v1/chat/completions' };
  if (!urls[provider]) throw new Error('Provedor de IA nao suportado.');
  const messages = [{role:'system',content:system}, ...turns.map(t => ({role:t.role,content:t.content || null,...(t.callId ? {tool_call_id:t.callId} : {}),...(t.calls ? {tool_calls:t.calls.map(c => ({id:c.id,type:'function',function:{name:c.name,arguments:JSON.stringify(c.arguments)}}))} : {})}))];
  const tokenLimit=provider==='openai'?{max_completion_tokens:maxTokens}:{max_tokens:maxTokens};
  const reasoning=provider==='openai' && /^gpt-5(?:[.-]|$)/.test(model)?{reasoning_effort:'low'}:{};
  return { url:urls[provider],headers,body:{model,messages,stream:false,...tokenLimit,...reasoning,...(config.conversationalOnly?{}:{tools:[{type:'function',function:tool}]})} };
}

export function parseProviderResponse(provider: string, payload: unknown): { text:string; calls:ToolCall[] } {
  if (!payload || typeof payload !== 'object') throw new Error('Resposta de IA invalida.');
  const value = payload as ProviderPayload;
  if (provider.toLowerCase() === 'anthropic') {
    if (!Array.isArray(value.content)) throw new Error('Resposta Anthropic invalida.');
    return {text:value.content.filter(b => b.type==='text').map(b => b.text).join('\n'),calls:value.content.filter(b => b.type==='tool_use').map(b => {
      if(!b.id || !b.name || !b.input || typeof b.input!=='object' || Array.isArray(b.input)) throw new Error('Ferramenta Anthropic invalida.');
      return {id:b.id,name:b.name,arguments:b.input};
    })};
  }
  const message = value.choices?.[0]?.message;
  if (!message) throw new Error('O provedor nao retornou mensagem.');
  return {text:message.content || '',calls:(message.tool_calls || []).map(c => {
    const args = JSON.parse(c.function.arguments);
    if (!args || typeof args !== 'object' || Array.isArray(args)) throw new Error('Argumentos de ferramenta invalidos.');
    return {id:c.id,name:c.function.name,arguments:args};
  })};
}

export function providerUsage(payload: unknown):TokenUsage {
  const root=payload && typeof payload==='object'?payload as {usage?:Record<string,unknown>}:{};
  const usage=root.usage ?? {};
  const token=(value:unknown)=>typeof value==='number' && Number.isSafeInteger(value) && value>=0?value:null;
  const input=token(usage.prompt_tokens ?? usage.input_tokens),output=token(usage.completion_tokens ?? usage.output_tokens);
  return {input_tokens:input,output_tokens:output,total_tokens:token(usage.total_tokens) ?? (input!==null && output!==null?input+output:null)};
}
export async function completeProvider(config: ProviderConfig, turns: Turn[], fetcher: typeof fetch = fetch, onUsage?:(usage:TokenUsage)=>void|Promise<void>) {
  const req = buildProviderRequest(config,turns);
  const response = await fetcher(req.url,{method:'POST',headers:req.headers,body:JSON.stringify(req.body),signal:AbortSignal.timeout(config.timeoutMs ?? 20000)});
  if (!response.ok) throw new Error(`Provedor de IA recusou a chamada (HTTP ${response.status}).`);
  const payload=await response.json();
  const usage=providerUsage(payload);
  if(onUsage) await onUsage(usage);
  if(payload?.choices?.[0]?.finish_reason==='length' || payload?.stop_reason==='max_tokens') throw new Error('O modelo atingiu o limite de saida. Consulte o historico antes de continuar.');
  return {...parseProviderResponse(config.provider,payload),usage};
}
