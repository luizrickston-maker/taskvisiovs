import { BUSINESS_SYSTEM, BUSINESS_TOOL, type ToolCall, type Turn } from './agent.ts';

export interface ProviderConfig { provider: string; key: string; model: string; prompt?: string; temperature?: number }
interface ProviderBlock {type:string;text?:string;id?:string;name?:string;input?:Record<string,unknown>}
interface ProviderPayload {content?:ProviderBlock[];choices?:{message?:{content?:string;tool_calls?:{id:string;function:{name:string;arguments:string}}[]}}[]}
export function buildProviderRequest(config: ProviderConfig, turns: Turn[]) {
  const provider = config.provider.toLowerCase();
  const native = provider !== 'openrouter';
  const model = native && config.model.includes('/') ? config.model.slice(config.model.indexOf('/') + 1) : config.model;
  const system = `${config.prompt || ''}\n\n${BUSINESS_SYSTEM}\nData atual: ${new Intl.DateTimeFormat('en-CA', { timeZone:'America/Sao_Paulo', year:'numeric',month:'2-digit',day:'2-digit' }).format(new Date())}`;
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
    return { url:'https://api.anthropic.com/v1/messages', headers:{'x-api-key':config.key,'anthropic-version':'2023-06-01','Content-Type':'application/json'}, body:{model,system,messages,max_tokens:4096,tools:[{name:BUSINESS_TOOL.name,description:BUSINESS_TOOL.description,input_schema:BUSINESS_TOOL.parameters}]} };
  }
  const urls: Record<string,string> = { openai:'https://api.openai.com/v1/chat/completions',google:'https://generativelanguage.googleapis.com/v1beta/openai/chat/completions',gemini:'https://generativelanguage.googleapis.com/v1beta/openai/chat/completions',openrouter:'https://openrouter.ai/api/v1/chat/completions' };
  if (!urls[provider]) throw new Error('Provedor de IA nao suportado.');
  const messages = [{role:'system',content:system}, ...turns.map(t => ({role:t.role,content:t.content || null,...(t.callId ? {tool_call_id:t.callId} : {}),...(t.calls ? {tool_calls:t.calls.map(c => ({id:c.id,type:'function',function:{name:c.name,arguments:JSON.stringify(c.arguments)}}))} : {})}))];
  const tokenLimit=provider==='openai'?{max_completion_tokens:4096}:{max_tokens:4096};
  return { url:urls[provider],headers:{Authorization:`Bearer ${config.key}`,'Content-Type':'application/json'},body:{model,messages,stream:false,...tokenLimit,tools:[{type:'function',function:BUSINESS_TOOL}]} };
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

export async function completeProvider(config: ProviderConfig, turns: Turn[], fetcher: typeof fetch = fetch) {
  const req = buildProviderRequest(config,turns);
  const response = await fetcher(req.url,{method:'POST',headers:req.headers,body:JSON.stringify(req.body),signal:AbortSignal.timeout(20000)});
  if (!response.ok) throw new Error(`Provedor de IA recusou a chamada (HTTP ${response.status}).`);
  return parseProviderResponse(config.provider,await response.json());
}
