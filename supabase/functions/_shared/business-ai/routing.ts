export type Tier = 'simple' | 'standard' | 'complex';
export interface RoutingAgent {
  id: string; user_id: string; is_active: boolean; is_default: boolean; routing_enabled?: boolean;
  model_name: string; model_name_simple?: string; model_name_standard?: string; model_name_complex?: string;
  api_key_id: string | null; api_key_id_simple?: string | null; api_key_id_standard?: string | null; api_key_id_complex?: string | null;
  system_prompt?: string; max_tokens?: number;
}
export interface RoutingKey { id: string; user_id: string; is_active: boolean; provider: string; api_key: string }
export interface RoutingStore {
  agent(userId: string, explicitId?: string): Promise<RoutingAgent | null>;
  key(userId: string, explicitId?: string): Promise<RoutingKey | null>;
}
const normalized = (text: string) => text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
export function classifyTask(input: string, previousUserInput = ''): { tier: Tier; reason: string } {
  const text = normalized(input);
  if (previousUserInput && /^(?:ok|entendido)[!.\s]*$/.test(text)) {
    const previous=classifyTask(previousUserInput);
    return {tier:previous.tier==='simple'?'standard':previous.tier,reason:'Confirmação contextual; mantém acesso às ferramentas do pedido anterior.'};
  }
  if (/^(?:oi|ola|bom dia|boa tarde|boa noite|obrigad[oa]|valeu|ok|entendido)[!.\s]*$/.test(text)) return { tier: 'simple', reason: 'Saudação ou confirmação curta, sem operação empresarial.' };
  const planning=/\b(?:crie|criar|monte|montar|elabore|elaborar|defina|definir|faca|fazer|prepare|preparar|desenvolva|desenvolver)\b.{0,50}\bplano\b/.test(text);
  const actions=text.match(/\b(?:crie|criar|adicione|adicionar|cadastre|cadastrar|altere|alterar|atualize|atualizar|exclua|excluir|apague|apagar|delegue|delegar|envie|enviar|liste|listar|conclua|concluir|importe|importar|gere|gerar)\b/g) ?? [];
  if (planning || actions.length>=2 || /\b(analis\w*|analise|planej\w*|planeje|estrateg\w*|compar\w*|previs\w*|tendenc\w*|gargal\w*|otimiz\w*|investig\w*|por que|porque|plano de acao|e depois|em seguida)\b/.test(text) || text.length > 600 || (text.match(/\b(?:depois|em seguida|alem disso|primeiro|segundo)\b/g)?.length ?? 0) >= 2) return { tier: 'complex', reason: 'Análise, planejamento ou pedido com múltiplas etapas.' };
  if (previousUserInput && /^(?:e (?:isso|amanha|depois)|continue|detalhe|explique melhor|como assim)[?.!\s]*$/.test(text)) {
    const previous = classifyTask(previousUserInput);
    return { tier: previous.tier === 'simple' ? 'standard' : previous.tier, reason: 'Continuação do pedido anterior, mantendo sua complexidade.' };
  }
  return { tier: 'standard', reason: 'Consulta ou operação empresarial direta.' };
}
export function isDailyPendingRequest(input: string): boolean {
  const text = normalized(input);
  if (/\b(crie|criar|exclua|apague|conclua|marque|pague|cancele)\b/.test(text)) return false;
  return /\b(hoje|do dia)\b/.test(text) && /\b(pendencias?|tarefas?|resumo|o que (?:eu )?tenho)\b/.test(text);
}
export function isCaixaRequest(input: string): boolean {
  const text = normalized(input);
  if (/\b(crie|criar|exclua|excluir|apague|apagar|conclua|concluir|marque|marcar|pague|pagar|cancele|cancelar|registre|registrar|adicione|adicionar|atualize|atualizar|transfira|transferir|lanca|lancar)\b/.test(text)) return false;
  if (!/\b(caixa|saldo|movimentacao|extrato)\b/.test(text)) return false;
  return /\b(como|qual|quanto|resumo|fechamento|o que|esta|hoje|saldo|extrato|mostra|mostre|veja|fecha|situacao|posicao)\b/.test(text);
}
export function modelConfigurationError(provider: string, model: string): string | null {
  if (!model.trim()) return 'Selecione um modelo de IA.';
  const parts = model.split('/');
  const name = parts.at(-1)!;
  if (/^o1-preview(?:-|$)/.test(name)) return 'O modelo o1-preview foi desativado. Selecione outro modelo, como GPT-4.1 nano.';
  if (provider === 'openrouter') return null;
  const family = provider === 'gemini' ? 'google' : provider;
  if (parts.length > 1 && parts[0] !== family) return `O modelo ${model} não corresponde à chave ${provider}.`;
  if (family === 'openai' && !/^(gpt-|o[134](?:-|$)|chatgpt-)/.test(name)) return 'Selecione um modelo OpenAI para esta chave.';
  if (family === 'google' && !/^gemini-/.test(name)) return 'Selecione um modelo Gemini para esta chave.';
  if (family === 'anthropic' && !/^claude-/.test(name)) return 'Selecione um modelo Anthropic para esta chave.';
  if (!['openai', 'google', 'anthropic'].includes(family)) return 'Provedor de IA não suportado.';
  return null;
}
export async function resolveRouting(userId: string, input: string, previousUserInput: string, store: RoutingStore, explicitId?: string) {
  const agent = await store.agent(userId, explicitId);
  if (agent && (agent.user_id !== userId || !agent.is_active || (explicitId ? agent.id !== explicitId : !agent.is_default))) throw new Error('Agente não encontrado, inativo ou fora da sua conta.');
  if (explicitId && !agent) throw new Error('Agente não encontrado ou inativo.');
  const decision = agent?.routing_enabled ? classifyTask(input, previousUserInput) : { tier: 'standard' as Tier, reason: agent ? 'Rotação desativada; modelo principal do agente.' : 'Nenhum agente padrão ativo; configuração de sistema.' };
  const tierKey = agent?.routing_enabled ? agent[`api_key_id_${decision.tier}`] : null;
  const keyId = tierKey || agent?.api_key_id || undefined;
  const key = await store.key(userId, keyId);
  if (!key || key.user_id !== userId || !key.is_active || (keyId && key.id !== keyId)) throw new Error('A chave selecionada não está ativa na sua conta. Cadastre ou selecione uma chave de IA válida.');
  const defaults: Record<string, string> = { openai: 'gpt-4o-mini', google: 'gemini-2.5-flash', gemini: 'gemini-2.5-flash', anthropic: 'claude-sonnet-4-5', openrouter: 'openai/gpt-4o-mini' };
  const model = (agent?.routing_enabled ? agent[`model_name_${decision.tier}`] : agent?.model_name) || agent?.model_name || defaults[key.provider] || '';
  const error = modelConfigurationError(key.provider, model);
  if (error) throw new Error(error);
  const modelName = key.provider === 'openrouter' ? model : model.split('/').at(-1)!;
  const budgets = { simple: 768, standard: 2048, complex: 4096 };
  const cap = Number.isFinite(agent?.max_tokens) && agent!.max_tokens! > 0 ? agent!.max_tokens! : 4096;
  const maxOutputTokens = Math.min(cap, budgets[decision.tier]);
  return {
    config: { provider: key.provider, key: key.api_key, model: modelName, prompt: agent?.system_prompt, maxOutputTokens, timeoutMs: decision.tier === 'complex' ? 55000 : 25000 },
    audit: { agent_id: agent?.id ?? null, tier: decision.tier, reason: decision.reason, provider: key.provider, model: modelName, routing_enabled: !!agent?.routing_enabled, max_output_tokens: maxOutputTokens },
  };
}
