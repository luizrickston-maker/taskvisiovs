import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { runStart, type NewCampaign, type StartPayload, type StartStore } from './start.ts';

// O status de nascimento mora no fio Deno (a porta de dados); o módulo puro só
// decide que ele vira `running` depois.
const indexSource = readFileSync(
  path.resolve(process.cwd(), 'supabase/functions/blast-start/index.ts'),
  'utf8'
);

const USER = 'user-1';
const WORKSPACE = 'ws-1';

const campaign: NonNullable<StartPayload['campaign']> = {
  name: 'Black friday',
  channel: 'agzap',
  message_base: 'Olá! Temos condição especial.',
  use_ai: false,
  ai_instructions: null,
  daily_limit: 100,
  window_start: '08:00',
  window_end: '18:00',
  interval_seconds: 45,
  starts_at: null,
};

type FakeState = {
  admin: boolean;
  campaign: { workspace_id: string; status: 'draft' | 'running' | 'paused' | 'completed' | 'cancelled' } | null;
  pending: number;
  created: Array<{ campaign: NewCampaign; createdBy: string }>;
  inserted: Array<{ campaignId: string; workspaceId: string; rows: { phone: string; status: string; error: string | null }[] }>;
  statuses: string[];
};

function makeState(overrides: Partial<FakeState> = {}): FakeState {
  return {
    admin: true,
    campaign: { workspace_id: WORKSPACE, status: 'draft' },
    pending: 3,
    created: [],
    inserted: [],
    statuses: [],
    ...overrides,
  };
}

function makeStore(state: FakeState): StartStore {
  return {
    isAdmin: async () => state.admin,
    getCampaign: async () => state.campaign,
    countPending: async () => state.pending,
    setStatus: async (_campaignId, status) => {
      state.statuses.push(status);
    },
    createCampaign: async (newCampaign, createdBy) => {
      state.created.push({ campaign: newCampaign, createdBy });
      return 'camp-new';
    },
    insertRecipients: async (campaignId, workspaceId, rows) => {
      state.inserted.push({ campaignId, workspaceId, rows });
    },
  };
}

function run(payload: StartPayload, state = makeState(), userId: string | null = USER) {
  const store = makeStore(state);
  return runStart({
    userId,
    payload,
    now: new Date('2026-12-04T12:00:00.000Z'),
    store,
  });
}

describe('runStart authentication', () => {
  it('refuses an unauthenticated call with 401 and writes nothing', async () => {
    const state = makeState();
    const result = await run({ workspace_id: WORKSPACE, campaign }, state, null);

    expect(result).toEqual({ status: 401, body: { error: 'não autenticado' } });
    expect(state.created).toHaveLength(0);
    expect(state.statuses).toHaveLength(0);
  });
});

describe('runStart creating', () => {
  const payload: StartPayload = {
    workspace_id: WORKSPACE,
    campaign,
    numbers: '11999998888\nsem número\n11999998888',
  };

  it('creates the campaign as a draft before it is started (BLAST-01)', () => {
    expect(indexSource).toContain('status: "draft"');
  });

  it('creates the campaign, queues the numbers and starts it (BLAST-01)', async () => {
    const state = makeState();

    const result = await run(payload, state);

    expect(result.status).toBe(200);
    expect(result.body).toEqual({
      ok: true,
      campaign_id: 'camp-new',
      status: 'running',
      pending: 1,
      invalid: 1,
    });
    expect(state.created).toHaveLength(1);
    expect(state.created[0].createdBy).toBe(USER);
    expect(state.created[0].campaign.workspace_id).toBe(WORKSPACE);
    expect(state.created[0].campaign.name).toBe('Black friday');
    // Fila criada antes de virar running.
    expect(state.inserted).toHaveLength(1);
    expect(state.statuses).toEqual(['running']);
  });

  it('keeps the normalized phone for valid lines and the raw text for invalid ones (BLAST-02)', async () => {
    const state = makeState();

    await run(payload, state);

    expect(state.inserted[0].rows).toEqual([
      { phone: '5511999998888', status: 'pending', error: null },
      { phone: 'sem número', status: 'invalid', error: 'não é um número de telefone' },
    ]);
  });

  it('deduplicates a number pasted twice (BLAST-01)', async () => {
    const state = makeState();

    await run({ ...payload, numbers: '11999998888\n(11) 99999-8888' }, state);

    expect(state.inserted[0].rows).toHaveLength(1);
    expect(state.inserted[0].rows[0].phone).toBe('5511999998888');
  });

  it('refuses a non-admin with 403 and creates nothing (BLAST-01)', async () => {
    const state = makeState({ admin: false });

    const result = await run(payload, state);

    expect(result).toEqual({ status: 403, body: { error: 'acesso negado' } });
    expect(state.created).toHaveLength(0);
    expect(state.inserted).toHaveLength(0);
    expect(state.statuses).toHaveLength(0);
  });

  it('refuses an inverted window with 400 and creates nothing (spec edge case)', async () => {
    const state = makeState();

    const result = await run(
      { ...payload, campaign: { ...campaign, window_start: '18:00', window_end: '08:00' } },
      state
    );

    expect(result).toEqual({
      status: 400,
      body: { error: 'a janela deve começar antes de terminar, no mesmo dia' },
    });
    expect(state.created).toHaveLength(0);
  });

  it('refuses an interval outside the allowed range with 400 (spec edge case)', async () => {
    const state = makeState();

    const result = await run({ ...payload, campaign: { ...campaign, interval_seconds: 5 } }, state);

    expect(result.status).toBe(400);
    expect(state.created).toHaveLength(0);
  });

  it('refuses a daily limit below 1 with 400 (spec edge case)', async () => {
    const state = makeState();

    const result = await run({ ...payload, campaign: { ...campaign, daily_limit: 0 } }, state);

    expect(result.status).toBe(400);
    expect(state.created).toHaveLength(0);
  });

  it('refuses a campaign whose numbers are all invalid (spec edge case)', async () => {
    const state = makeState();

    const result = await run({ ...payload, numbers: 'sem número\n12345' }, state);

    expect(result).toEqual({
      status: 400,
      body: { error: 'pelo menos um número válido é obrigatório' },
    });
    expect(state.created).toHaveLength(0);
  });

  it('refuses a missing workspace with 400', async () => {
    const state = makeState();

    const result = await run({ campaign, numbers: '11999998888' }, state);

    expect(result).toEqual({ status: 400, body: { error: 'workspace é obrigatório' } });
  });

  it('refuses a body with neither campaign nor id with 400', async () => {
    const state = makeState();

    const result = await run({}, state);

    expect(result).toEqual({ status: 400, body: { error: 'informe a campanha ou o id de um disparo' } });
  });
});

describe('runStart starting an existing campaign', () => {
  it('starts a draft that still has a queue (BLAST-01)', async () => {
    const state = makeState();

    const result = await run({ campaign_id: 'camp-1' }, state);

    expect(result).toEqual({
      status: 200,
      body: { ok: true, campaign_id: 'camp-1', status: 'running', pending: 3 },
    });
    expect(state.statuses).toEqual(['running']);
  });

  it('refuses a campaign without a pending recipient and leaves its status alone (BLAST-01)', async () => {
    const state = makeState({ pending: 0 });

    const result = await run({ campaign_id: 'camp-1' }, state);

    expect(result).toEqual({ status: 400, body: { error: 'sem destinatários pendentes' } });
    expect(state.statuses).toHaveLength(0);
  });

  it('refuses a campaign that is not a draft (BLAST-05)', async () => {
    const state = makeState({ campaign: { workspace_id: WORKSPACE, status: 'running' } });

    const result = await run({ campaign_id: 'camp-1' }, state);

    expect(result).toEqual({ status: 400, body: { error: 'disparo está running; nada a iniciar' } });
    expect(state.statuses).toHaveLength(0);
  });

  it('refuses a non-admin with 403 (BLAST-01)', async () => {
    const state = makeState({ admin: false });

    const result = await run({ campaign_id: 'camp-1' }, state);

    expect(result).toEqual({ status: 403, body: { error: 'acesso negado' } });
    expect(state.statuses).toHaveLength(0);
  });

  it('answers 404 for an unknown campaign', async () => {
    const state = makeState({ campaign: null });

    const result = await run({ campaign_id: 'nao-existe' }, state);

    expect(result).toEqual({ status: 404, body: { error: 'disparo não encontrado' } });
    expect(state.statuses).toHaveLength(0);
  });
});
