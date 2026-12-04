import { describe, expect, it } from 'vitest';
import {
  PERSONALIZE_TIMEOUT_MS,
  buildRewritePrompt,
  personalize,
  type PersonalizeDeps,
  type PersonalizeInput,
} from './personalize.ts';
import type { ProviderConfig } from '../business-ai/provider.ts';

const input: PersonalizeInput = {
  base: 'Olá! Temos condição especial para você.',
  instructions: 'Use tom informal e termine com uma pergunta.',
  recipient: '5511999998888',
};

const openAiKey: ProviderConfig = {
  provider: 'openai',
  key: 'sk-teste',
  model: 'gpt-4o-mini',
};

function openAiBody(content: string): unknown {
  return { choices: [{ message: { content } }] };
}

type Made = { deps: PersonalizeDeps; calls: { url: string; init: RequestInit }[] };

function makeDeps(options: {
  config?: ProviderConfig | null;
  respond?: () => { ok: boolean; status: number; statusText: string; payload?: unknown };
  hangOnAbort?: boolean;
  throwOnCall?: boolean;
} = {}): Made {
  const calls: { url: string; init: RequestInit }[] = [];
  const deps: PersonalizeDeps = {
    config: async () => (options.config === undefined ? openAiKey : options.config),
    fetchImpl: async (url, init) => {
      calls.push({ url, init });
      if (options.throwOnCall) throw new Error('rede caiu');
      if (options.hangOnAbort) {
        return new Promise((_resolve, reject) => {
          init.signal?.addEventListener('abort', () => {
            const error = new Error('timeout');
            error.name = 'TimeoutError';
            reject(error);
          });
        });
      }
      const response = options.respond?.() ?? { ok: true, status: 200, statusText: 'OK', payload: openAiBody('') };
      return {
        ok: response.ok,
        status: response.status,
        statusText: response.statusText,
        json: async () => response.payload ?? {},
      };
    },
  };
  return { deps, calls };
}

function sentBody(call: { init: RequestInit }): Record<string, unknown> {
  return JSON.parse(String(call.init.body)) as Record<string, unknown>;
}

describe('buildRewritePrompt', () => {
  it('carries the base message, the instructions and the recipient (BLAST-03)', () => {
    const prompt = buildRewritePrompt(input);

    expect(prompt).toContain('Olá! Temos condição especial para você.');
    expect(prompt).toContain('Use tom informal e termine com uma pergunta.');
    expect(prompt).toContain('5511999998888');
    expect(prompt).toContain('somente o texto final');
  });

  it('works without instructions', () => {
    const prompt = buildRewritePrompt({ ...input, instructions: null });

    expect(prompt).toContain('mantenha a mensagem clara e direta');
    expect(prompt).toContain('Olá! Temos condição especial para você.');
  });
});

describe('personalize', () => {
  it('returns the rewritten text when the provider answers (BLAST-03)', async () => {
    const { deps, calls } = makeDeps({
      respond: () => ({ ok: true, status: 200, statusText: 'OK', payload: openAiBody('  Oi! Bora conversar?  ') }),
    });

    const result = await personalize(input, deps);

    expect(result).toEqual({ text: 'Oi! Bora conversar?', fallback: false });
    expect(calls).toHaveLength(1);
    expect(calls[0].url).toBe('https://api.openai.com/v1/chat/completions');
    expect(calls[0].init.headers).toMatchObject({ Authorization: 'Bearer sk-teste' });
    const body = sentBody(calls[0]);
    expect(String((body.messages as Array<{ content: string }>)[1].content)).toContain(
      'Olá! Temos condição especial para você.'
    );
  });

  it('falls back to the base message when there is no key (BLAST-03)', async () => {
    const { deps, calls } = makeDeps({ config: null });

    const result = await personalize(input, deps);

    expect(result).toEqual({ text: input.base, fallback: true });
    expect(calls).toHaveLength(0);
  });

  it('falls back to the base message when the provider refuses (BLAST-03)', async () => {
    const { deps } = makeDeps({
      respond: () => ({ ok: false, status: 429, statusText: 'Too Many Requests' }),
    });

    expect(await personalize(input, deps)).toEqual({ text: input.base, fallback: true });
  });

  it('falls back to the base message on a network error (BLAST-03)', async () => {
    const { deps } = makeDeps({ throwOnCall: true });

    expect(await personalize(input, deps)).toEqual({ text: input.base, fallback: true });
  });

  it('falls back to the base message when the model returns nothing (BLAST-03)', async () => {
    const { deps } = makeDeps({
      respond: () => ({ ok: true, status: 200, statusText: 'OK', payload: openAiBody('   \n ') }),
    });

    expect(await personalize(input, deps)).toEqual({ text: input.base, fallback: true });
  });

  it('falls back to the base message when the payload is not a message (BLAST-03)', async () => {
    const { deps } = makeDeps({
      respond: () => ({ ok: true, status: 200, statusText: 'OK', payload: { unexpected: true } }),
    });

    expect(await personalize(input, deps)).toEqual({ text: input.base, fallback: true });
  });

  it('falls back when the request times out (BLAST-03)', async () => {
    const { deps } = makeDeps({ hangOnAbort: true });

    const result = await personalize(input, { ...deps, timeoutMs: 1 });

    expect(result).toEqual({ text: input.base, fallback: true });
    expect(PERSONALIZE_TIMEOUT_MS).toBe(10_000);
  });

  it('understands an anthropic payload', async () => {
    const anthropic: ProviderConfig = { provider: 'anthropic', key: 'ant-teste', model: 'claude-sonnet-4-5' };
    const { deps, calls } = makeDeps({
      config: anthropic,
      respond: () => ({
        ok: true,
        status: 200,
        statusText: 'OK',
        payload: { content: [{ type: 'text', text: 'Mensagem reescrita.' }] },
      }),
    });

    const result = await personalize(input, deps);

    expect(result).toEqual({ text: 'Mensagem reescrita.', fallback: false });
    expect(calls[0].url).toBe('https://api.anthropic.com/v1/messages');
    expect(calls[0].init.headers).toMatchObject({ 'x-api-key': 'ant-teste' });
  });

  it('falls back for a provider this version does not speak', async () => {
    const { deps } = makeDeps({
      config: { provider: 'outro', key: 'k', model: 'm' },
    });

    expect(await personalize(input, deps)).toEqual({ text: input.base, fallback: true });
  });
});
