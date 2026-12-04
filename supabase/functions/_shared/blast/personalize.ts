/**
 * Disparo: reescrita da mensagem por destinatário (puro, AD-003).
 *
 * A IA nunca decide se a mensagem sai: `personalize` devolve sempre um texto.
 * Falta de chave, erro do provedor, timeout ou resposta vazia caem no texto
 * base com `fallback: true`, para a fila nunca travar por causa da IA.
 */

import { parseProviderResponse, type ProviderConfig } from '../business-ai/provider.ts';

/** Só o que este módulo precisa saber de uma resposta HTTP. */
type HttpResponseLike = {
  ok: boolean;
  status: number;
  statusText: string;
  json(): Promise<unknown>;
};

export type PersonalizeInput = {
  /** A mensagem que sairia sem IA. */
  base: string;
  /** Orientação opcional do admin (tom, tamanho, conteúdo). */
  instructions: string | null;
  /** O destinatário: em v1, o número normalizado. */
  recipient: string;
};

export type PersonalizeResult = {
  text: string;
  fallback: boolean;
};

export type PersonalizeDeps = {
  /** Chave ativa do workspace; null = sem IA disponível. */
  config(): Promise<ProviderConfig | null>;
  fetchImpl(url: string, init: RequestInit): Promise<HttpResponseLike>;
  timeoutMs?: number;
};

export const PERSONALIZE_TIMEOUT_MS = 10_000;

const PROVIDER_URLS: Record<string, string> = {
  openai: 'https://api.openai.com/v1/chat/completions',
  google: 'https://generativelanguage.googleapis.com/v1beta/openai/chat/completions',
  gemini: 'https://generativelanguage.googleapis.com/v1beta/openai/chat/completions',
  openrouter: 'https://openrouter.ai/api/v1/chat/completions',
  anthropic: 'https://api.anthropic.com/v1/messages',
};

function fallback(base: string): PersonalizeResult {
  return { text: base, fallback: true };
}

/** O pedido de reescrita: um system enxuto, sem o assistente de negócio. */
export function buildRewritePrompt(input: PersonalizeInput): string {
  const instructions = input.instructions?.trim()
    ? `Instruções do usuário: ${input.instructions.trim()}`
    : 'Instruções do usuário: mantenha a mensagem clara e direta.';
  return [
    'Você reescreve mensagens de WhatsApp em português do Brasil.',
    instructions,
    'Mensagem base:',
    input.base,
    `Destinatário: ${input.recipient}`,
    'Devolva somente o texto final da mensagem, sem aspas e sem comentários.',
  ].join('\n');
}

function buildRequest(config: ProviderConfig, prompt: string): { url: string; headers: Record<string, string>; body: Record<string, unknown> } {
  const provider = config.provider.toLowerCase();
  const native = provider !== 'openrouter';
  const model =
    native && config.model.includes('/')
      ? config.model.slice(config.model.indexOf('/') + 1)
      : config.model;
  const maxTokens = config.maxOutputTokens ?? 1024;

  if (provider === 'anthropic') {
    return {
      url: PROVIDER_URLS.anthropic,
      headers: {
        'x-api-key': config.key,
        'anthropic-version': '2023-06-01',
        'Content-Type': 'application/json',
      },
      body: { model, system: 'Responda em português do Brasil.', messages: [{ role: 'user', content: prompt }], max_tokens: maxTokens },
    };
  }

  const url = PROVIDER_URLS[provider];
  if (!url) throw new Error('Provedor de IA nao suportado.');
  return {
    url,
    headers: { Authorization: `Bearer ${config.key}`, 'Content-Type': 'application/json' },
    body: {
      model,
      messages: [
        { role: 'system', content: 'Responda em português do Brasil.' },
        { role: 'user', content: prompt },
      ],
      max_tokens: maxTokens,
      stream: false,
    },
  };
}

/**
 * Devolve a mensagem reescrita, ou a base quando qualquer etapa falha.
 * `fallback: true` é o que a fila grava em `ai_fallback`.
 */
export async function personalize(
  input: PersonalizeInput,
  deps: PersonalizeDeps
): Promise<PersonalizeResult> {
  const config = await deps.config();
  if (!config || !config.key) return fallback(input.base);

  try {
    const request = buildRequest(config, buildRewritePrompt(input));
    const response = await deps.fetchImpl(request.url, {
      method: 'POST',
      headers: request.headers,
      body: JSON.stringify(request.body),
      signal: AbortSignal.timeout(deps.timeoutMs ?? PERSONALIZE_TIMEOUT_MS),
    });
    if (!response.ok) return fallback(input.base);

    const payload = await response.json();
    const { text } = parseProviderResponse(config.provider, payload);
    const trimmed = text.trim();
    return trimmed ? { text: trimmed, fallback: false } : fallback(input.base);
  } catch {
    return fallback(input.base);
  }
}
