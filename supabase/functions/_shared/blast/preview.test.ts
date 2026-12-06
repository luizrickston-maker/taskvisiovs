import { describe, expect, it } from 'vitest';
import { runPreview, type PreviewDeps, type PreviewPayload } from './preview.ts';
import type { ProviderConfig } from '../business-ai/provider.ts';

const USER = 'user-1';
const WORKSPACE = 'ws-1';

const payload: PreviewPayload = {
  workspace_id: WORKSPACE,
  message_base: 'Olá! Temos condição especial para você.',
  instructions: 'Use tom informal.',
  recipient: '5511999998888',
};

type Made = { deps: PreviewDeps; calls: string[] };

function makeDeps(
  overrides: Partial<PreviewDeps> = {},
  payloadOverride: PreviewPayload = payload
): Made {
  const calls: string[] = [];
  const deps: PreviewDeps = {
    userId: USER,
    payload: payloadOverride,
    isAdmin: async () => true,
    resolveAi: async (): Promise<ProviderConfig | null> => ({
      provider: 'openai',
      key: 'sk-teste',
      model: 'gpt-4o-mini',
    }),
    fetchImpl: async (url) => {
      calls.push(url);
      return new Response(JSON.stringify({ choices: [{ message: { content: 'Oi! Bora conversar?' } }] }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    },
    ...overrides,
  };
  return { deps, calls };
}

describe('runPreview', () => {
  it('refuses an unauthenticated call with 401', async () => {
    const made = makeDeps({ userId: null });

    expect(await runPreview(made.deps)).toEqual({ status: 401, body: { error: 'não autenticado' } });
    expect(made.calls).toHaveLength(0);
  });

  it('refuses a non-admin with 403 (BLAST-01)', async () => {
    const made = makeDeps({ isAdmin: async () => false });

    expect(await runPreview(made.deps)).toEqual({ status: 403, body: { error: 'acesso negado' } });
    expect(made.calls).toHaveLength(0);
  });

  it('refuses a missing workspace or message with 400', async () => {
    const noWorkspace = makeDeps({}, { ...payload, workspace_id: undefined });
    expect(await runPreview(noWorkspace.deps)).toEqual({
      status: 400,
      body: { error: 'workspace é obrigatório' },
    });

    const noMessage = makeDeps({}, { ...payload, message_base: '   ' });
    expect(await runPreview(noMessage.deps)).toEqual({
      status: 400,
      body: { error: 'mensagem é obrigatória' },
    });
  });

  it('answers with the rewritten sample (BLAST-03)', async () => {
    const made = makeDeps();

    const result = await runPreview(made.deps);

    expect(result).toEqual({
      status: 200,
      body: { message: 'Oi! Bora conversar?', fallback: false },
    });
    expect(made.calls[0]).toContain('api.openai.com');
  });

  it('answers with the base message when there is no active key (BLAST-03)', async () => {
    const made = makeDeps({ resolveAi: async () => null });

    const result = await runPreview(made.deps);

    expect(result).toEqual({
      status: 200,
      body: { message: payload.message_base, fallback: true },
    });
    expect(made.calls).toHaveLength(0);
  });

  it('answers with the base message when the provider refuses (BLAST-03)', async () => {
    const made = makeDeps({
      fetchImpl: async () => new Response('fora do ar', { status: 503 }),
    });

    const result = await runPreview(made.deps);

    expect(result).toEqual({
      status: 200,
      body: { message: payload.message_base, fallback: true },
    });
  });
});
