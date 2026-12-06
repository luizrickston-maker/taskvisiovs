import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Client } from 'pg';
import { scratchUrl } from './connection';
import { expectFailure as expectSqlFailure } from './pg-helpers';

// The suite owns every row it creates: two workspaces (one per admin), a
// plain member of the first and one campaign with its queue. Nothing shared
// with the seed fixtures is touched, so file order cannot matter.
const ADMIN = '11111111-1111-4111-8111-1111111111b1';
const MEMBER = '11111111-1111-4111-8111-1111111111b2';
const OTHER_ADMIN = '11111111-1111-4111-8111-1111111111b3';
const WORKSPACE = '22222222-2222-4222-8222-2222222222b1';
const OTHER_WORKSPACE = '22222222-2222-4222-8222-2222222222b2';
const CAMPAIGN = '33333333-3333-4333-8333-3333333333b1';

const CAMPAIGN_COLUMNS = [
  'id',
  'workspace_id',
  'created_by',
  'name',
  'channel',
  'message_base',
  'use_ai',
  'ai_instructions',
  'daily_limit',
  'window_start',
  'window_end',
  'interval_seconds',
  'status',
  'starts_at',
  'created_at',
  'updated_at',
];

const RECIPIENT_COLUMNS = [
  'id',
  'campaign_id',
  'workspace_id',
  'phone',
  'name',
  'status',
  'message_final',
  'error',
  'ai_fallback',
  'available_at',
  'sent_at',
  'finished_at',
  'created_at',
];

const ATTEMPT_COLUMNS = [
  'id',
  'recipient_id',
  'campaign_id',
  'workspace_id',
  'status',
  'detail',
  'created_at',
];

let client: Client;

async function claims(user: string | null): Promise<void> {
  const value = user === null ? null : JSON.stringify({ sub: user, role: 'authenticated' });
  await client.query('SELECT set_config($1, $2, false)', ['request.jwt.claims', value]);
}

/** Runs subsequent statements as `authenticated` carrying that identity. */
async function asUser(user: string): Promise<void> {
  await client.query('RESET ROLE');
  await claims(user);
  await client.query('SET ROLE authenticated');
}

async function asSuperuser(): Promise<void> {
  await client.query('RESET ROLE');
  await claims(null);
}

async function expectFailure(
  sql: string,
  params: unknown[],
  expected: { code: string; constraint?: string; messageIncludes?: string }
): Promise<void> {
  await expectSqlFailure(client, sql, params, expected);
}

async function insertCampaign(extra: Record<string, unknown> = {}): Promise<string> {
  await asSuperuser();
  const rows = await client.query<{ id: string }>(
    `INSERT INTO public.blast_campaigns
       (workspace_id, created_by, name, message_base, daily_limit,
        window_start, window_end, interval_seconds, status)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
     RETURNING id`,
    [
      extra.workspace_id ?? WORKSPACE,
      ADMIN,
      extra.name ?? 'Disparo de teste',
      extra.message_base ?? 'Olá! Mensagem de teste.',
      extra.daily_limit ?? 50,
      extra.window_start ?? '08:00',
      extra.window_end ?? '18:00',
      extra.interval_seconds ?? 45,
      extra.status ?? 'draft',
    ]
  );
  return rows.rows[0].id;
}

async function insertRecipient(
  campaignId: string,
  extra: Partial<Record<string, unknown>> = {}
): Promise<string> {
  await asSuperuser();
  const rows = await client.query<{ id: string }>(
    `INSERT INTO public.blast_recipients
       (campaign_id, workspace_id, phone, status, sent_at, finished_at, error)
     VALUES ($1, $2, $3, $4, $5, $6, $7)
     RETURNING id`,
    [
      campaignId,
      extra.workspace_id ?? WORKSPACE,
      extra.phone ?? '5511999998888',
      extra.status ?? 'pending',
      extra.sent_at ?? null,
      extra.finished_at ?? null,
      extra.error ?? null,
    ]
  );
  return rows.rows[0].id;
}

beforeAll(async () => {
  client = new Client({ connectionString: scratchUrl() });
  await client.connect();

  await asSuperuser();
  await client.query(
    `INSERT INTO auth.users (id, email) VALUES
       ($1, 'blast.admin@fixture.test'),
       ($2, 'blast.member@fixture.test'),
       ($3, 'blast.other-admin@fixture.test')`,
    [ADMIN, MEMBER, OTHER_ADMIN]
  );
  // The on_workspace_created trigger registers each owner in
  // workspace_members with role 'owner' - that is what is_workspace_admin sees.
  await client.query(
    `INSERT INTO public.workspaces (id, owner_user_id, name)
     VALUES ($1, $2, 'Blast Workspace'),
            ($3, $4, 'Other Blast Workspace')`,
    [WORKSPACE, ADMIN, OTHER_WORKSPACE, OTHER_ADMIN]
  );
  // A plain member of the SAME workspace: the negative control for AD-006.
  await client.query(
    `INSERT INTO public.workspace_members (workspace_id, user_id, role)
     VALUES ($1, $2, 'member')`,
    [WORKSPACE, MEMBER]
  );
});

afterAll(async () => {
  await asSuperuser();
  await client.query('DELETE FROM public.workspaces WHERE id IN ($1, $2)', [
    WORKSPACE,
    OTHER_WORKSPACE,
  ]);
  await client.query('DELETE FROM auth.users WHERE id IN ($1, $2, $3)', [
    ADMIN,
    MEMBER,
    OTHER_ADMIN,
  ]);
  await client?.end();
});

describe('blast tables columns', () => {
  it('creates the three tables with exactly the columns the design lists', async () => {
    await asSuperuser();
    const tables = ['blast_campaigns', 'blast_recipients', 'blast_send_attempts'];
    const columns = await client.query<{ table_name: string; column_name: string }>(
      `SELECT table_name, column_name FROM information_schema.columns
        WHERE table_schema = 'public' AND table_name = ANY($1)
        ORDER BY table_name, ordinal_position`,
      [tables]
    );

    const byTable = new Map<string, string[]>();
    for (const row of columns.rows) {
      const list = byTable.get(row.table_name) ?? [];
      list.push(row.column_name);
      byTable.set(row.table_name, list);
    }

    expect(byTable.get('blast_campaigns')).toEqual(CAMPAIGN_COLUMNS);
    expect(byTable.get('blast_recipients')).toEqual(RECIPIENT_COLUMNS);
    expect(byTable.get('blast_send_attempts')).toEqual(ATTEMPT_COLUMNS);
  });

  it('types the scheduling columns as time, int and timestamptz', async () => {
    await asSuperuser();
    const rows = await client.query<{ table_name: string; column_name: string; data_type: string }>(
      `SELECT table_name, column_name, data_type FROM information_schema.columns
        WHERE table_schema = 'public'
          AND (table_name, column_name) IN (
            ('blast_campaigns', 'window_start'),
            ('blast_campaigns', 'window_end'),
            ('blast_campaigns', 'daily_limit'),
            ('blast_campaigns', 'interval_seconds'),
            ('blast_campaigns', 'starts_at'),
            ('blast_recipients', 'available_at'),
            ('blast_recipients', 'sent_at'),
            ('blast_recipients', 'finished_at')
          )`
    );
    const byName = new Map(
      rows.rows.map((row) => [`${row.table_name}.${row.column_name}`, row.data_type])
    );

    expect(byName.get('blast_campaigns.window_start')).toBe('time without time zone');
    expect(byName.get('blast_campaigns.window_end')).toBe('time without time zone');
    expect(byName.get('blast_campaigns.daily_limit')).toBe('integer');
    expect(byName.get('blast_campaigns.interval_seconds')).toBe('integer');
    expect(byName.get('blast_campaigns.starts_at')).toBe('timestamp with time zone');
    expect(byName.get('blast_recipients.available_at')).toBe('timestamp with time zone');
    expect(byName.get('blast_recipients.sent_at')).toBe('timestamp with time zone');
    expect(byName.get('blast_recipients.finished_at')).toBe('timestamp with time zone');
  });
});

describe('blast CHECK constraints and uniqueness', () => {
  it('rejects a channel other than agzap or whatsapp_cloud (BLAST-06)', async () => {
    await asSuperuser();
    await expectFailure(
      `INSERT INTO public.blast_campaigns
         (workspace_id, name, message_base, daily_limit, interval_seconds, channel)
       VALUES ($1, 'Canal errado', 'mensagem', 10, 30, 'telegram')`,
      [WORKSPACE],
      { code: '23514', constraint: 'blast_campaigns_channel_check' }
    );
  });

  it('rejects a status outside the five allowed (BLAST-05)', async () => {
    await asSuperuser();
    await expectFailure(
      `INSERT INTO public.blast_campaigns
         (workspace_id, name, message_base, daily_limit, interval_seconds, status)
       VALUES ($1, 'Status errado', 'mensagem', 10, 30, 'sending')`,
      [WORKSPACE],
      { code: '23514', constraint: 'blast_campaigns_status_check' }
    );
  });

  it('rejects a daily limit below 1 (spec edge case)', async () => {
    await asSuperuser();
    await expectFailure(
      `INSERT INTO public.blast_campaigns
         (workspace_id, name, message_base, daily_limit, interval_seconds)
       VALUES ($1, 'Limite zero', 'mensagem', 0, 30)`,
      [WORKSPACE],
      { code: '23514', constraint: 'blast_campaigns_daily_limit_check' }
    );
  });

  it('rejects a window that does not start before it ends (spec edge case)', async () => {
    await asSuperuser();
    await expectFailure(
      `INSERT INTO public.blast_campaigns
         (workspace_id, name, message_base, daily_limit, interval_seconds,
          window_start, window_end)
       VALUES ($1, 'Janela invertida', 'mensagem', 10, 30, '18:00', '08:00')`,
      [WORKSPACE],
      { code: '23514', constraint: 'blast_campaigns_window_check' }
    );
  });

  it('rejects an interval outside 10-3600 seconds (spec edge case)', async () => {
    await asSuperuser();
    await expectFailure(
      `INSERT INTO public.blast_campaigns
         (workspace_id, name, message_base, daily_limit, interval_seconds)
       VALUES ($1, 'Intervalo curto', 'mensagem', 10, 5)`,
      [WORKSPACE],
      { code: '23514', constraint: 'blast_campaigns_interval_check' }
    );
    await expectFailure(
      `INSERT INTO public.blast_campaigns
         (workspace_id, name, message_base, daily_limit, interval_seconds)
       VALUES ($1, 'Intervalo longo', 'mensagem', 10, 7200)`,
      [WORKSPACE],
      { code: '23514', constraint: 'blast_campaigns_interval_check' }
    );
  });

  it('keeps an unusable line as `invalid` history but never queues it (BLAST-02)', async () => {
    await asSuperuser();
    const campaignId = await insertCampaign();
    // A linha inválida é gravada com o texto original, com o motivo.
    await client.query(
      `INSERT INTO public.blast_recipients
         (campaign_id, workspace_id, phone, status, error, finished_at)
       VALUES ($1, $2, 'não-número', 'invalid', 'não é um número de telefone', now())`,
      [campaignId, WORKSPACE]
    );
    // Mas texto nenhum entra como pendente: a fila só aceita número discável.
    await expectFailure(
      `INSERT INTO public.blast_recipients (campaign_id, workspace_id, phone, status)
       VALUES ($1, $2, 'outra linha inválida', 'pending')`,
      [campaignId, WORKSPACE],
      { code: '23514', constraint: 'blast_recipients_dialable_check' }
    );
  });

  it('rejects an empty or overlong phone', async () => {
    await asSuperuser();
    const campaignId = await insertCampaign();
    // status invalid isola o CHECK de formato: o de discável só cobre
    // pending/sent.
    await expectFailure(
      `INSERT INTO public.blast_recipients
         (campaign_id, workspace_id, phone, status, finished_at)
       VALUES ($1, $2, '   ', 'invalid', now())`,
      [campaignId, WORKSPACE],
      { code: '23514', constraint: 'blast_recipients_phone_check' }
    );
    await expectFailure(
      `INSERT INTO public.blast_recipients
         (campaign_id, workspace_id, phone, status, finished_at)
       VALUES ($1, $2, repeat('9', 41), 'invalid', now())`,
      [campaignId, WORKSPACE],
      { code: '23514', constraint: 'blast_recipients_phone_check' }
    );
  });

  it('rejects a recipient status outside the five allowed (BLAST-02)', async () => {
    await asSuperuser();
    const campaignId = await insertCampaign();
    // finished_at vem preenchido para que só o CHECK de status possa falhar.
    await expectFailure(
      `INSERT INTO public.blast_recipients
         (campaign_id, workspace_id, phone, status, finished_at)
       VALUES ($1, $2, '5511888887777', 'queued', now())`,
      [campaignId, WORKSPACE],
      { code: '23514', constraint: 'blast_recipients_status_check' }
    );
  });

  it('rejects `sent` without sent_at and any final status without finished_at', async () => {
    await asSuperuser();
    const campaignId = await insertCampaign();
    await expectFailure(
      `INSERT INTO public.blast_recipients
         (campaign_id, workspace_id, phone, status, finished_at)
       VALUES ($1, $2, '5511777776666', 'sent', now())`,
      [campaignId, WORKSPACE],
      { code: '23514', constraint: 'blast_recipients_sent_at_check' }
    );
    await expectFailure(
      `INSERT INTO public.blast_recipients
         (campaign_id, workspace_id, phone, status)
       VALUES ($1, $2, '5511777775555', 'failed')`,
      [campaignId, WORKSPACE],
      { code: '23514', constraint: 'blast_recipients_finished_check' }
    );
  });

  it('keeps exactly one queue row per phone per campaign (BLAST-01)', async () => {
    await asSuperuser();
    const campaignId = await insertCampaign();
    await insertRecipient(campaignId, { phone: '5511666665555' });

    await expectFailure(
      `INSERT INTO public.blast_recipients (campaign_id, workspace_id, phone)
       VALUES ($1, $2, '5511666665555')`,
      [campaignId, WORKSPACE],
      { code: '23505', constraint: 'blast_recipients_campaign_phone_key' }
    );
  });

  it('records each attempt with a status the design allows', async () => {
    await asSuperuser();
    const campaignId = await insertCampaign();
    const recipientId = await insertRecipient(campaignId, {
      phone: '5511555554444',
      status: 'failed',
      finished_at: new Date().toISOString(),
      error: 'agzap_500: boom',
    });
    await client.query(
      `INSERT INTO public.blast_send_attempts
         (recipient_id, campaign_id, workspace_id, status, detail)
       VALUES ($1, $2, $3, 'failed', 'agzap_500: boom')`,
      [recipientId, campaignId, WORKSPACE]
    );

    await expectFailure(
      `INSERT INTO public.blast_send_attempts
         (recipient_id, campaign_id, workspace_id, status)
       VALUES ($1, $2, $3, 'skipped')`,
      [recipientId, campaignId, WORKSPACE],
      { code: '23514', constraint: 'blast_send_attempts_status_check' }
    );
  });
});

describe('row-level security on the three blast tables', () => {
  it('enables RLS on all three tables', async () => {
    await asSuperuser();
    const flags = await client.query<{ relname: string; relrowsecurity: boolean }>(
      `SELECT c.relname, c.relrowsecurity
         FROM pg_class c
         JOIN pg_namespace n ON n.oid = c.relnamespace
        WHERE n.nspname = 'public'
          AND c.relname IN ('blast_campaigns', 'blast_recipients', 'blast_send_attempts')`
    );
    expect(flags.rows).toHaveLength(3);
    expect(flags.rows.every((row) => row.relrowsecurity)).toBe(true);
  });

  it('shows the campaign to the admin of its workspace (BLAST-01)', async () => {
    const campaignId = await insertCampaign({ name: 'Visível para o admin' });
    await asUser(ADMIN);
    const rows = await client.query<{ id: string }>(
      `SELECT id FROM public.blast_campaigns WHERE id = $1`,
      [campaignId]
    );
    await asSuperuser();
    expect(rows.rows).toHaveLength(1);
    expect(rows.rows[0].id).toBe(campaignId);
  });

  it('gives a plain member of the same workspace zero rows (AD-006)', async () => {
    const campaignId = await insertCampaign({ name: 'Invisível para o membro' });
    await asUser(MEMBER);
    const campaigns = await client.query<{ count: string }>(
      `SELECT count(*)::text AS count FROM public.blast_campaigns WHERE id = $1`,
      [campaignId]
    );
    const recipients = await client.query<{ count: string }>(
      `SELECT count(*)::text AS count FROM public.blast_recipients`
    );
    const attempts = await client.query<{ count: string }>(
      `SELECT count(*)::text AS count FROM public.blast_send_attempts`
    );
    await asSuperuser();

    expect(campaigns.rows[0].count).toBe('0');
    expect(recipients.rows[0].count).toBe('0');
    expect(attempts.rows[0].count).toBe('0');
  });

  it('gives an admin of ANOTHER workspace zero rows', async () => {
    const campaignId = await insertCampaign({ name: 'De outro workspace' });
    await asUser(OTHER_ADMIN);
    const rows = await client.query<{ count: string }>(
      `SELECT count(*)::text AS count FROM public.blast_campaigns WHERE id = $1`,
      [campaignId]
    );
    await asSuperuser();
    expect(rows.rows[0].count).toBe('0');
  });

  it('refuses a plain member writing a campaign (BLAST-01)', async () => {
    await asUser(MEMBER);
    await expectFailure(
      `INSERT INTO public.blast_campaigns
         (workspace_id, name, message_base, daily_limit, interval_seconds)
       VALUES ($1, 'Membro não cria', 'mensagem', 10, 30)`,
      [WORKSPACE],
      { code: '42501' }
    );
    await asSuperuser();
  });

  it('lets the admin update the campaign status (BLAST-05)', async () => {
    // Nasce `running` para a transição testada (running -> paused) ser uma das
    // que a máquina de estados permite.
    const campaignId = await insertCampaign({ name: 'Pausar este', status: 'running' });
    await asUser(ADMIN);
    const updated = await client.query<{ status: string }>(
      `UPDATE public.blast_campaigns SET status = 'paused' WHERE id = $1 RETURNING status`,
      [campaignId]
    );
    await asSuperuser();
    expect(updated.rows[0].status).toBe('paused');
  });
});

describe('blast_daily_stats view', () => {
  it('groups sent, failed and invalid per campaign and day in São Paulo time', async () => {
    await asSuperuser();
    const campaignId = await insertCampaign({ name: 'Métricas' });
    const stamped = '2026-12-04T13:00:00.000Z'; // 10:00 in America/Sao_Paulo
    await insertRecipient(campaignId, {
      phone: '5511000001111',
      status: 'sent',
      sent_at: stamped,
      finished_at: stamped,
    });
    await insertRecipient(campaignId, {
      phone: '5511000002222',
      status: 'sent',
      sent_at: stamped,
      finished_at: stamped,
    });
    await insertRecipient(campaignId, {
      phone: '5511000003333',
      status: 'failed',
      finished_at: stamped,
      error: 'timeout',
    });
    await insertRecipient(campaignId, {
      phone: '5511000004444',
      status: 'invalid',
      finished_at: stamped,
      error: 'sem DDD',
    });

    await asUser(ADMIN);
    const rows = await client.query<{
      campaign_id: string;
      day: string;
      sent: string;
      failed: string;
      invalid: string;
    }>(
      `SELECT campaign_id::text AS campaign_id, day::text AS day,
              sent::text AS sent, failed::text AS failed, invalid::text AS invalid
         FROM public.blast_daily_stats
        WHERE campaign_id = $1`,
      [campaignId]
    );
    await asSuperuser();

    expect(rows.rows).toHaveLength(1);
    expect(rows.rows[0]).toEqual({
      campaign_id: campaignId,
      day: '2026-12-04',
      sent: '2',
      failed: '1',
      invalid: '1',
    });
  });

  it('gives a plain member zero rows through the view (AD-006)', async () => {
    await asUser(MEMBER);
    const rows = await client.query<{ count: string }>(
      `SELECT count(*)::text AS count FROM public.blast_daily_stats`
    );
    await asSuperuser();
    expect(rows.rows[0].count).toBe('0');
  });
});

describe('blast_claim_recipient', () => {
  async function queue(...phones: string[]): Promise<string> {
    await asSuperuser();
    const campaignId = await insertCampaign({ name: 'Fila do motor' });
    for (const phone of phones) {
      await insertRecipient(campaignId, { phone });
    }
    return campaignId;
  }

  it('hands out the oldest ready row once and pushes it past the interval', async () => {
    await asSuperuser();
    const campaignId = await queue('5511000001111', '5511000002222');

    const first = await client.query<{ id: string; phone: string }>(
      `SELECT id, phone FROM public.blast_claim_recipient($1, 30)`,
      [campaignId]
    );
    expect(first.rows).toHaveLength(1);
    expect(first.rows[0].phone).toBe('5511000001111');

    const bumped = await client.query<{ available_at: Date }>(
      `SELECT available_at FROM public.blast_recipients WHERE id = $1`,
      [first.rows[0].id]
    );
    // Empurrado pelo intervalo: o tick seguinte não pega a mesma linha na hora.
    const ahead = bumped.rows[0].available_at.getTime() - Date.now();
    expect(ahead).toBeGreaterThan(25_000);
    expect(ahead).toBeLessThan(31_000);

    const second = await client.query<{ phone: string }>(
      `SELECT phone FROM public.blast_claim_recipient($1, 30)`,
      [campaignId]
    );
    expect(second.rows.map((row) => row.phone)).toEqual(['5511000002222']);
  });

  it('returns nothing when the queue has no ready row', async () => {
    await asSuperuser();
    const campaignId = await queue();
    await client.query(
      `INSERT INTO public.blast_recipients
         (campaign_id, workspace_id, phone, status, available_at)
       VALUES ($1, $2, '5511000003333', 'pending', now() + interval '1 hour')`,
      [campaignId, WORKSPACE]
    );

    const claimed = await client.query(
      `SELECT id FROM public.blast_claim_recipient($1, 30)`,
      [campaignId]
    );
    expect(claimed.rowCount).toBe(0);
  });

  it('never hands out a row that is not pending', async () => {
    await asSuperuser();
    const campaignId = await insertCampaign({ name: 'Só pendente' });
    await insertRecipient(campaignId, {
      phone: '5511000004444',
      status: 'sent',
      sent_at: new Date().toISOString(),
      finished_at: new Date().toISOString(),
    });

    const claimed = await client.query(
      `SELECT id FROM public.blast_claim_recipient($1, 30)`,
      [campaignId]
    );
    expect(claimed.rowCount).toBe(0);
  });

  it('skips a row another transaction is holding (BLAST-02)', async () => {
    await asSuperuser();
    const campaignId = await queue('5511000005555', '5511000006666');

    const other = new Client({ connectionString: scratchUrl() });
    await other.connect();
    try {
      await other.query('BEGIN');
      const held = await other.query<{ id: string }>(
        `SELECT id FROM public.blast_claim_recipient($1, 30)`,
        [campaignId]
      );
      expect(held.rowCount).toBe(1);

      // Segunda conexão, mesma fila: a linha travada é pulada, não esperada.
      const second = await client.query<{ phone: string }>(
        `SELECT phone FROM public.blast_claim_recipient($1, 30)`,
        [campaignId]
      );
      expect(second.rows.map((row) => row.phone)).toEqual(['5511000006666']);

      await other.query('ROLLBACK');
    } finally {
      await other.end();
    }
  });

  it('is executable by service_role only', async () => {
    await asSuperuser();
    const grants = await client.query<{ authenticated: boolean; via_public: boolean }>(
      `SELECT has_function_privilege('authenticated', 'public.blast_claim_recipient(uuid, int)', 'EXECUTE')
                AS authenticated,
              has_function_privilege('public', 'public.blast_claim_recipient(uuid, int)', 'EXECUTE')
                AS via_public`
    );
    expect(grants.rows[0]).toEqual({ authenticated: false, via_public: false });

    const service = await client.query<{ ok: boolean }>(
      `SELECT has_function_privilege('service_role', 'public.blast_claim_recipient(uuid, int)', 'EXECUTE') AS ok`
    );
    expect(service.rows[0].ok).toBe(true);
  });
});

describe('blast_campaign status machine (AD-002, BLAST-05)', () => {
  async function transition(from: string, to: string): Promise<void> {
    await asSuperuser();
    const campaignId = await insertCampaign({ status: from, name: `de ${from} para ${to}` });
    await client.query(`UPDATE public.blast_campaigns SET status = $1 WHERE id = $2`, [
      to,
      campaignId,
    ]);
    const after = await client.query<{ status: string }>(
      `SELECT status FROM public.blast_campaigns WHERE id = $1`,
      [campaignId]
    );
    expect(after.rows[0].status).toBe(to);
  }

  it('allows every transition the module performs', async () => {
    await transition('draft', 'running');
    await transition('running', 'paused');
    await transition('paused', 'running');
    await transition('running', 'completed');
    await transition('completed', 'running');
    await transition('running', 'cancelled');
    await transition('draft', 'cancelled');
    await transition('paused', 'cancelled');
  });

  it('refuses to resume a cancelled blast', async () => {
    await asSuperuser();
    const campaignId = await insertCampaign({ status: 'cancelled', name: 'cancelado' });

    await expectFailure(
      `UPDATE public.blast_campaigns SET status = 'running' WHERE id = $1`,
      [campaignId],
      { code: '23514', messageIncludes: 'transicao invalida: cancelled -> running' }
    );
  });

  it('refuses to pause a draft or restart a completed one without a retry', async () => {
    await asSuperuser();
    const draft = await insertCampaign({ status: 'draft', name: 'rascunho' });
    await expectFailure(
      `UPDATE public.blast_campaigns SET status = 'paused' WHERE id = $1`,
      [draft],
      { code: '23514', messageIncludes: 'transicao invalida: draft -> paused' }
    );

    const done = await insertCampaign({ status: 'completed', name: 'concluido' });
    await expectFailure(
      `UPDATE public.blast_campaigns SET status = 'paused' WHERE id = $1`,
      [done],
      { code: '23514', messageIncludes: 'transicao invalida: completed -> paused' }
    );
  });

  it('leaves the row untouched when the update is refused', async () => {
    await asSuperuser();
    const campaignId = await insertCampaign({ status: 'cancelled', name: 'intacto' });

    await expectFailure(
      `UPDATE public.blast_campaigns SET status = 'running', name = 'mexido' WHERE id = $1`,
      [campaignId],
      { code: '23514' }
    );

    const row = await client.query<{ status: string; name: string }>(
      `SELECT status, name FROM public.blast_campaigns WHERE id = $1`,
      [campaignId]
    );
    expect(row.rows[0]).toEqual({ status: 'cancelled', name: 'intacto' });
  });
});

describe('pg_cron wiring', () => {
  it('schedules blast-dispatch every minute and defines the trigger function', async () => {
    await asSuperuser();
    const jobs = await client.query<{ schedule: string; command: string }>(
      `SELECT schedule, command FROM cron.job WHERE jobname = 'blast-dispatch'`
    );
    expect(jobs.rows).toHaveLength(1);
    expect(jobs.rows[0].schedule).toBe('* * * * *');
    expect(jobs.rows[0].command).toContain('trigger_blast_dispatch');

    const fn = await client.query<{ count: string }>(
      `SELECT count(*)::text AS count FROM pg_proc
        WHERE proname = 'trigger_blast_dispatch' AND pronamespace = 'public'::regnamespace`
    );
    expect(fn.rows[0].count).toBe('1');
  });
});
