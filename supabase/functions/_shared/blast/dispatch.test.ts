import { describe, expect, it } from 'vitest';
import {
  dayStartIso,
  runDispatch,
  type BlastAttempt,
  type BlastCampaignRow,
  type BlastStore,
  type DispatchDeps,
} from './dispatch.ts';

// 09:00 em Brasília: dentro da janela 08:00-18:00.
const NOW = new Date('2026-12-04T12:00:00.000Z');
const SECRET = 'segredo-do-cron';

function campaign(overrides: Partial<BlastCampaignRow> = {}): BlastCampaignRow {
  return {
    id: 'camp-1',
    workspace_id: 'ws-1',
    created_by: 'user-1',
    message_base: 'Olá! Mensagem base.',
    use_ai: false,
    ai_instructions: null,
    daily_limit: 50,
    window_start: '08:00:00',
    window_end: '18:00:00',
    interval_seconds: 30,
    status: 'running',
    starts_at: null,
    channel: 'agzap',
    ...overrides,
  };
}

type FakeState = {
  campaigns: BlastCampaignRow[];
  pending: { id: string; available_at: string; phone: string }[];
  sentToday: number;
  recorded: Array<{ id: string; patch: Parameters<BlastStore['recordSend']>[1] }>;
  attempts: BlastAttempt[];
  completed: string[];
  listCalls: number;
};

function makeState(overrides: Partial<FakeState> = {}): FakeState {
  return {
    campaigns: [campaign()],
    pending: [
      { id: 'r1', available_at: '2026-12-04T11:00:00.000Z', phone: '5511999998888' },
    ],
    sentToday: 0,
    recorded: [],
    attempts: [],
    completed: [],
    listCalls: 0,
    ...overrides,
  };
}

function makeStore(state: FakeState): BlastStore {
  return {
    listRunningCampaigns: async () => {
      state.listCalls += 1;
      return state.campaigns;
    },
    countSentToday: async () => state.sentToday,
    listPending: async (_campaignId, nowIso, limit) =>
      state.pending
        .filter((row) => row.available_at <= nowIso)
        .slice(0, limit)
        .map(({ id, available_at }) => ({ id, available_at })),
    claim: async () => {
      const row = state.pending.shift();
      return row ? { id: row.id, phone: row.phone } : null;
    },
    recordSend: async (id, patch) => {
      state.recorded.push({ id, patch });
    },
    insertAttempt: async (attempt) => {
      state.attempts.push(attempt);
    },
    countPending: async () => state.pending.length,
    completeCampaign: async (campaignId) => {
      state.completed.push(campaignId);
    },
  };
}

type Made = { deps: DispatchDeps; state: FakeState; sleeps: number[]; fetches: string[] };

function makeDeps(overrides: Partial<DispatchDeps> = {}, state = makeState()): Made {
  const sleeps: number[] = [];
  const fetches: string[] = [];
  const deps: DispatchDeps = {
    secret: SECRET,
    expectedSecret: SECRET,
    now: NOW,
    store: makeStore(state),
    env: (name) =>
      name === 'AGZAP_URL' ? 'https://app.agzap.com.br/send' : name === 'AGZAP_TOKEN' ? 'token' : undefined,
    fetchImpl: async (url) => {
      fetches.push(url);
      return new Response(JSON.stringify({ choices: [{ message: { content: 'Mensagem reescrita.' } }] }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    },
    resolveAi: async () => null,
    sleep: async (ms) => {
      sleeps.push(ms);
    },
    ...overrides,
  };
  return { deps, state, sleeps, fetches };
}

function refusingFetch(status: number, body: string): DispatchDeps['fetchImpl'] {
  return async () => new Response(body, { status });
}

describe('runDispatch authentication', () => {
  it('refuses a wrong or missing secret with 401 and touches nothing (BLAST-02)', async () => {
    const wrong = makeDeps({ secret: 'errado' });
    expect(await runDispatch(wrong.deps)).toEqual({ status: 401, body: { error: 'unauthorized' } });
    expect(wrong.state.listCalls).toBe(0);

    const missing = makeDeps({ secret: null });
    expect(await runDispatch(missing.deps)).toEqual({ status: 401, body: { error: 'unauthorized' } });
    expect(missing.state.listCalls).toBe(0);
  });
});

describe('runDispatch with no work', () => {
  it('answers 200 without sending when no campaign is running (BLAST-02)', async () => {
    const made = makeDeps({}, makeState({ campaigns: [], pending: [] }));

    const result = await runDispatch(made.deps);

    expect(result.status).toBe(200);
    expect(result.body).toEqual({ ok: true, campaigns: 0, sent: 0, failed: 0 });
    expect(made.state.recorded).toHaveLength(0);
  });
});

describe('runDispatch decisions', () => {
  it('sends nothing outside the window and reports the reason (BLAST-02)', async () => {
    const made = makeDeps({ now: new Date('2026-12-04T23:30:00.000Z') });

    const result = await runDispatch(made.deps);

    expect(result.body.blocked).toEqual({ 'camp-1': 'window' });
    expect(made.state.recorded).toHaveLength(0);
    expect(made.state.attempts).toHaveLength(0);
  });

  it('sends nothing once the daily limit is reached (BLAST-02)', async () => {
    const state = makeState({ sentToday: 50 });
    const made = makeDeps({}, state);

    const result = await runDispatch(made.deps);

    expect(result.body.blocked).toEqual({ 'camp-1': 'limit' });
    expect(state.recorded).toHaveLength(0);
  });

  it('sends nothing before starts_at (BLAST-07)', async () => {
    const state = makeState({
      campaigns: [campaign({ starts_at: '2026-12-05T11:00:00.000Z' })],
    });
    const made = makeDeps({}, state);

    const result = await runDispatch(made.deps);

    expect(result.body.blocked).toEqual({ 'camp-1': 'starts_at' });
    expect(state.recorded).toHaveLength(0);
  });

  it('ignores a campaign whose channel is not agzap (BLAST-06)', async () => {
    const state = makeState({ campaigns: [campaign({ channel: 'whatsapp_cloud' })] });
    const made = makeDeps({}, state);

    const result = await runDispatch(made.deps);

    expect(result.body.sent).toBe(0);
    expect(state.recorded).toHaveLength(0);
  });
});

describe('runDispatch sending', () => {
  it('records a successful send with the final message and the attempt (BLAST-04)', async () => {
    const made = makeDeps();

    const result = await runDispatch(made.deps);

    expect(result.status).toBe(200);
    expect(result.body).toMatchObject({ ok: true, sent: 1, failed: 0 });
    expect(made.state.recorded).toHaveLength(1);
    expect(made.state.recorded[0].patch).toMatchObject({
      status: 'sent',
      messageFinal: 'Olá! Mensagem base.',
      error: null,
      aiFallback: false,
      sentAt: expect.any(String),
      finishedAt: expect.any(String),
    });
    expect(made.state.attempts).toHaveLength(1);
    expect(made.state.attempts[0]).toMatchObject({
      recipientId: 'r1',
      campaignId: 'camp-1',
      workspaceId: 'ws-1',
      status: 'sent',
      detail: null,
    });
  });

  it('records a failed send with the provider detail and the attempt (BLAST-04)', async () => {
    const made = makeDeps({ fetchImpl: refusingFetch(500, 'boom') });

    const result = await runDispatch(made.deps);

    expect(result.body).toMatchObject({ sent: 0, failed: 1 });
    expect(made.state.recorded[0].patch).toMatchObject({
      status: 'failed',
      error: 'agzap_500: boom',
      sentAt: null,
    });
    expect(made.state.attempts[0]).toMatchObject({ status: 'failed', detail: 'agzap_500: boom' });
  });

  it('records a timeout as a failed recipient with a timeout attempt (BLAST-02)', async () => {
    const made = makeDeps({
      fetchImpl: async () => {
        const abort = new Error('aborted');
        abort.name = 'AbortError';
        throw abort;
      },
    });

    const result = await runDispatch(made.deps);

    expect(result.body).toMatchObject({ sent: 0, failed: 1 });
    expect(made.state.recorded[0].patch).toMatchObject({
      status: 'failed',
      error: 'timeout',
      sentAt: null,
    });
    expect(made.state.attempts[0]).toMatchObject({ status: 'timeout', detail: null });
  });

  it('spaces two sends of the same campaign by the interval (BLAST-02)', async () => {
    const state = makeState({
      pending: [
        { id: 'r1', available_at: '2026-12-04T11:00:00.000Z', phone: '5511999998888' },
        { id: 'r2', available_at: '2026-12-04T11:00:01.000Z', phone: '5521988887777' },
        { id: 'r3', available_at: '2026-12-04T11:00:02.000Z', phone: '5531977776666' },
      ],
    });
    const made = makeDeps({}, state);

    const result = await runDispatch(made.deps);

    // interval_seconds 30 => ceil(60/30) = 2 mensagens por execução.
    expect(result.body.sent).toBe(2);
    expect(made.sleeps).toEqual([30_000]);
    expect(state.pending).toHaveLength(1);
  });

  it('completes the campaign when the queue empties (BLAST-05)', async () => {
    const made = makeDeps();

    await runDispatch(made.deps);

    expect(made.state.completed).toEqual(['camp-1']);
  });

  it('leaves the campaign running while recipients remain', async () => {
    const state = makeState({
      pending: [
        { id: 'r1', available_at: '2026-12-04T11:00:00.000Z', phone: '5511999998888' },
        { id: 'r2', available_at: '2026-12-04T11:00:01.000Z', phone: '5521988887777' },
        { id: 'r3', available_at: '2026-12-04T11:00:02.000Z', phone: '5531977776666' },
      ],
    });
    const made = makeDeps({}, state);

    await runDispatch(made.deps);

    expect(state.completed).toHaveLength(0);
    expect(state.pending).toHaveLength(1);
  });
});

describe('runDispatch personalization', () => {
  it('sends the rewritten message when a key is active (BLAST-03)', async () => {
    const made = makeDeps({
      resolveAi: async () => ({ provider: 'openai', key: 'sk-teste', model: 'gpt-4o-mini' }),
    });
    made.state.campaigns = [campaign({ use_ai: true, ai_instructions: 'Tom informal.' })];

    const result = await runDispatch(made.deps);

    expect(result.body.sent).toBe(1);
    expect(made.state.recorded[0].patch).toMatchObject({
      status: 'sent',
      messageFinal: 'Mensagem reescrita.',
      aiFallback: false,
    });
    expect(made.fetches[0]).toContain('api.openai.com');
  });

  it('falls back to the base message and flags it when there is no key (BLAST-03)', async () => {
    const made = makeDeps({ resolveAi: async () => null });
    made.state.campaigns = [campaign({ use_ai: true })];

    const result = await runDispatch(made.deps);

    expect(result.body.sent).toBe(1);
    expect(made.state.recorded[0].patch).toMatchObject({
      messageFinal: 'Olá! Mensagem base.',
      aiFallback: true,
    });
    expect(made.fetches.filter((url) => url.includes('openai'))).toHaveLength(0);
  });

  it('falls back to the base message when the provider refuses (BLAST-03)', async () => {
    const made = makeDeps({
      resolveAi: async () => ({ provider: 'openai', key: 'sk-teste', model: 'gpt-4o-mini' }),
      // Só a IA recusa; o agzap responde normalmente.
      fetchImpl: async (url) =>
        url.includes('openai')
          ? new Response('indisponível', { status: 503 })
          : new Response('ok', { status: 200 }),
    });
    made.state.campaigns = [campaign({ use_ai: true })];

    await runDispatch(made.deps);

    expect(made.state.recorded[0].patch).toMatchObject({
      messageFinal: 'Olá! Mensagem base.',
      aiFallback: true,
    });
    // A recusa veio da IA; o envio para o agzap continua na mesma chamada.
    expect(made.state.attempts[0].status).toBe('sent');
  });
});

describe('dayStartIso', () => {
  it('names midnight in Brasília, not in UTC (BLAST-04)', () => {
    expect(dayStartIso(NOW)).toBe('2026-12-04T00:00:00-03:00');
    // 02:30Z do dia 5 ainda é dia 4 em Brasília.
    expect(dayStartIso(new Date('2026-12-05T02:30:00.000Z'))).toBe('2026-12-04T00:00:00-03:00');
  });
});
