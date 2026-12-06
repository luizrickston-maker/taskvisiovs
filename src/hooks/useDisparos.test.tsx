import { describe, expect, it, vi, beforeEach } from 'vitest';
import { renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import {
  aplicarAcao,
  buscarDisparos,
  disparoKeys,
  iniciarDisparo,
  useDisparos,
  type StartPayload,
} from './useDisparos';
import type { BlastCampaign } from '@/lib/disparo';

const mocks = vi.hoisted(() => {
  const state: {
    tables: Record<string, { data: unknown; error: { message: string } | null }>;
    rpcs: Record<string, { data: unknown; error: { message: string } | null }>;
    updates: Array<{ table: string; patch: Record<string, unknown>; filters: Array<[string, unknown]> }>;
  } = { tables: {}, rpcs: {}, updates: [] };

  const builder = (table: string) => {
    const filters: Array<[string, unknown]> = [];
    let patch: Record<string, unknown> | null = null;
    const b = {
      select: () => b,
      update: (value: Record<string, unknown>) => {
        patch = value;
        return b;
      },
      eq: (column: string, value: unknown) => {
        filters.push([column, value]);
        return b;
      },
      order: () => b,
      limit: () => b,
      single: () => b,
      maybeSingle: () => b,
      then: (
        resolve: (value: unknown) => unknown,
        reject?: (reason: unknown) => unknown
      ) => {
        if (patch) {
          state.updates.push({ table, patch, filters });
          return Promise.resolve({ data: null, error: null }).then(resolve, reject);
        }
        const result = state.tables[table] ?? { data: [], error: null };
        return Promise.resolve(result).then(resolve, reject);
      },
    };
    return b;
  };

  return {
    state,
    from: vi.fn((table: string) => builder(table)),
    rpc: vi.fn((name: string) => ({
      then: (resolve: (value: unknown) => unknown, reject?: (reason: unknown) => unknown) =>
        Promise.resolve(state.rpcs[name] ?? { data: null, error: null }).then(resolve, reject),
    })),
    invoke: vi.fn(),
  };
});

vi.mock('@/integrations/supabase/client', () => ({
  supabase: { from: mocks.from, rpc: mocks.rpc, functions: { invoke: mocks.invoke } },
}));

vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

const payload: StartPayload = {
  workspace_id: 'ws-1',
  numbers: '11999998888',
  campaign: {
    name: 'Black friday',
    channel: 'agzap',
    message_base: 'Olá!',
    use_ai: false,
    ai_instructions: null,
    daily_limit: 50,
    window_start: '08:00',
    window_end: '18:00',
    interval_seconds: 45,
    starts_at: null,
  },
};

const campaign: BlastCampaign = {
  id: 'camp-1',
  workspace_id: 'ws-1',
  created_by: 'user-1',
  name: 'Black friday',
  channel: 'agzap',
  message_base: 'Olá!',
  use_ai: false,
  ai_instructions: null,
  daily_limit: 50,
  window_start: '08:00',
  window_end: '18:00',
  interval_seconds: 45,
  status: 'running',
  starts_at: null,
  created_at: '2026-12-04T12:00:00Z',
  updated_at: '2026-12-04T12:00:00Z',
};

function makeWrapper() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
}

function respond(status: number, body: unknown) {
  return { status, json: async () => body } as unknown as Response;
}

beforeEach(() => {
  mocks.invoke.mockReset();
  mocks.from.mockClear();
  mocks.rpc.mockClear();
  mocks.state.tables = {};
  mocks.state.rpcs = {};
  mocks.state.updates = [];
});

describe('iniciarDisparo', () => {
  it('posts the form to blast-start', async () => {
    mocks.invoke.mockResolvedValue({ data: { ok: true, campaign_id: 'camp-1' }, error: null, response: null });

    const result = await iniciarDisparo(payload);

    expect(result).toEqual({ ok: true, campaign_id: 'camp-1' });
    expect(mocks.invoke).toHaveBeenCalledWith('blast-start', { body: payload });
  });

  it('surfaces the server message on a 400', async () => {
    mocks.invoke.mockResolvedValue({
      data: null,
      error: { message: 'Edge Function returned a non-2xx status code' },
      response: respond(400, { error: 'a janela deve começar antes de terminar, no mesmo dia' }),
    });

    await expect(iniciarDisparo(payload)).rejects.toThrow(
      'a janela deve começar antes de terminar, no mesmo dia'
    );
  });

  it('falls back to the transport message when there is no body', async () => {
    mocks.invoke.mockResolvedValue({
      data: null,
      error: { message: 'Failed to fetch' },
      response: null,
    });

    await expect(iniciarDisparo(payload)).rejects.toThrow('Failed to fetch');
  });
});

describe('buscarDisparos', () => {
  it('returns each campaign with its queue progress (BLAST-04)', async () => {
    mocks.state.tables['blast_campaigns'] = { data: [campaign], error: null };
    mocks.state.tables['blast_recipients'] = {
      data: [
        { campaign_id: 'camp-1', status: 'sent' },
        { campaign_id: 'camp-1', status: 'sent' },
        { campaign_id: 'camp-1', status: 'failed' },
        { campaign_id: 'camp-1', status: 'pending' },
      ],
      error: null,
    };

    const rows = await buscarDisparos('ws-1');

    expect(rows).toHaveLength(1);
    expect(rows[0].progress).toEqual({
      sent: 2,
      failed: 1,
      pending: 1,
      invalid: 0,
      skipped: 0,
      total: 4,
    });
  });

  it('throws the database message instead of returning an empty list', async () => {
    mocks.state.tables['blast_campaigns'] = { data: null, error: { message: 'permission denied' } };

    await expect(buscarDisparos('ws-1')).rejects.toThrow('permission denied');
  });
});

describe('aplicarAcao', () => {
  it('pauses a running campaign', async () => {
    await expect(aplicarAcao(campaign, 'pause')).resolves.toBe('pause');

    expect(mocks.state.updates).toHaveLength(1);
    expect(mocks.state.updates[0]).toMatchObject({
      table: 'blast_campaigns',
      patch: { status: 'paused' },
      filters: [
        ['id', 'camp-1'],
        ['status', 'running'],
      ],
    });
  });

  it('resumes a paused campaign back to running (BLAST-05)', async () => {
    await expect(aplicarAcao({ ...campaign, status: 'paused' }, 'resume')).resolves.toBe('resume');

    expect(mocks.state.updates[0]).toMatchObject({
      table: 'blast_campaigns',
      patch: { status: 'running' },
      filters: [
        ['id', 'camp-1'],
        ['status', 'paused'],
      ],
    });
  });

  it('marks the remaining queue as skipped when cancelling (BLAST-05)', async () => {
    await aplicarAcao(campaign, 'cancel');

    expect(mocks.state.updates).toHaveLength(2);
    expect(mocks.state.updates[1]).toMatchObject({
      table: 'blast_recipients',
      patch: { status: 'skipped' },
      filters: [
        ['campaign_id', 'camp-1'],
        ['status', 'pending'],
      ],
    });
  });

  it('refuses to resume a cancelled campaign and writes nothing (BLAST-05)', async () => {
    const cancelled = { ...campaign, status: 'cancelled' as const };

    await expect(aplicarAcao(cancelled, 'resume')).rejects.toThrow(
      'não é possível mudar de "Cancelado" para "Enviando"'
    );
    expect(mocks.state.updates).toHaveLength(0);
  });

  it('puts failed recipients back in the queue on retry (BLAST-05)', async () => {
    const completed = { ...campaign, status: 'completed' as const };

    await expect(aplicarAcao(completed, 'retry')).resolves.toBe('retry');

    expect(mocks.state.updates[0]).toMatchObject({
      table: 'blast_recipients',
      patch: {
        status: 'pending',
        error: null,
        finished_at: null,
        sent_at: null,
        available_at: expect.any(String),
      },
      filters: [
        ['campaign_id', 'camp-1'],
        ['status', 'failed'],
      ],
    });
    // Concluído volta a rodar para o motor pegar a fila.
    expect(mocks.state.updates[1]).toMatchObject({
      table: 'blast_campaigns',
      patch: { status: 'running' },
    });
  });
});

describe('useDisparos', () => {
  it('reads the workspace once and loads the campaigns', async () => {
    mocks.state.rpcs['get_my_workspace_id'] = { data: 'ws-1', error: null };
    mocks.state.tables['blast_campaigns'] = { data: [campaign], error: null };
    mocks.state.tables['blast_recipients'] = { data: [], error: null };

    const { result } = renderHook(() => useDisparos('ws-1'), { wrapper: makeWrapper() });

    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(result.current.data).toHaveLength(1);
    expect(result.current.data?.[0].progress.total).toBe(0);
  });

  it('does not query while the workspace is unknown', () => {
    const { result } = renderHook(() => useDisparos(undefined), { wrapper: makeWrapper() });

    expect(result.current.fetchStatus).toBe('idle');
    expect(mocks.from).not.toHaveBeenCalled();
    expect(disparoKeys.list(undefined)).toEqual(['disparos', 'list', undefined]);
  });
});
