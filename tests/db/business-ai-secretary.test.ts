import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Client } from 'pg';
import { scratchUrl } from './connection';

const actor = '10000000-0000-4000-8000-00000000ba21';
const other = '10000000-0000-4000-8000-00000000ba22';
const ws = '20000000-0000-4000-8000-00000000ba21';
const otherWs = '20000000-0000-4000-8000-00000000ba22';

// Fixed past dates: today must stay empty so the default-payload case is exact.
const d1 = '2019-03-05';
const d2 = '2019-03-10';
const d3 = '2019-03-20';
const d4 = '2019-04-01';

let db: Client;
let run: string;
let otherRun: string;
let day: string;

const reset = () => db.query('RESET ROLE');

async function command(call: string, value: unknown, runId = run, user = actor) {
  await reset();
  await db.query('SET ROLE service_role');
  return (await db.query('SELECT business_ai_delegate($1,$2,$3,$4) AS result', [user, runId, call, value])).rows[0].result;
}

/** Calls the summary function itself, bypassing business_ai_command. */
async function direct(callData: unknown, runId: string, user = actor) {
  await reset();
  await db.query("SELECT set_config('request.jwt.claims',$1,false)", [JSON.stringify({ sub: user, role: 'authenticated' })]);
  await db.query('SET ROLE service_role');
  return (await db.query('SELECT business_ai_caixa_summary(r,$1) AS result FROM business_ai_runs r WHERE r.id=$2', [callData, runId])).rows[0].result;
}

async function add(tipo: 'entrada' | 'saida', valor: number, date: string, workspace = ws, descricao = 'linha') {
  return (await db.query(
    'INSERT INTO pj_caixa_transacoes(workspace_id,created_by,tipo,descricao,valor,data,forma_pagamento) VALUES($1,$2,$3,$4,$5,$6,$7) RETURNING id',
    [workspace, actor, tipo, descricao, valor, date, 'pix']
  )).rows[0].id;
}

beforeAll(async () => {
  db = new Client({ connectionString: scratchUrl() });
  await db.connect();
  await db.query('INSERT INTO auth.users(id,email) VALUES($1,$2),($3,$4)', [actor, 'secretary-a@test.local', other, 'secretary-b@test.local']);
  await db.query('INSERT INTO workspaces(id,name,owner_user_id) VALUES($1,$2,$3),($4,$5,$6)', [ws, 'Secretary', actor, otherWs, 'Secretary other', other]);
  await db.query("INSERT INTO workspace_members(workspace_id,user_id,role) VALUES($1,$2,'owner'),($3,$4,'owner') ON CONFLICT DO NOTHING", [ws, actor, otherWs, other]);
  run = (await db.query("INSERT INTO business_ai_runs(workspace_id,actor_id,request_key,channel,input) VALUES($1,$2,'secretary-test','app','test') RETURNING id", [ws, actor])).rows[0].id;
  otherRun = (await db.query("INSERT INTO business_ai_runs(workspace_id,actor_id,request_key,channel,input) VALUES($1,$2,'secretary-other','app','test') RETURNING id", [otherWs, other])).rows[0].id;
  day = (await db.query("SELECT ((now() AT TIME ZONE 'America/Sao_Paulo')::date)::text AS day")).rows[0].day;
});

afterAll(async () => {
  await reset();
  await db.query('DELETE FROM pj_caixa_transacoes WHERE workspace_id=ANY($1::uuid[])', [[ws, otherWs]]);
  await db.query('DELETE FROM business_ai_runs WHERE workspace_id=ANY($1::uuid[])', [[ws, otherWs]]);
  await db.query('DELETE FROM workspaces WHERE id=ANY($1::uuid[])', [[ws, otherWs]]);
  await db.query('DELETE FROM auth.users WHERE id=ANY($1::uuid[])', [[actor, other]]);
  await db.end();
});

describe('business AI secretary', () => {
  it('SEC-02: names the filterable fields instead of a bare Unknown filter field', async () => {
    const unknown = await command('filter-unknown', { operation: 'list', resource: 'time_blocks', filters: { description: 'x' } });
    expect(unknown.ok).toBe(false);
    expect(unknown.code).toBe('P0001');
    // Real columns of time_blocks minus hidden/blocked ones, with id kept.
    expect(unknown.error).toBe('Unknown filter field description; filterable fields: id, title, start_time, end_time, date, type, completed, color');
    expect(unknown.error).not.toContain('user_id');
    expect(unknown.error).not.toContain('created_at');

    // Blocked fields keep the old wording, untouched by the new message.
    const blocked = await command('filter-forbidden', { operation: 'list', resource: 'projects', filters: { workspace_id: ws } });
    expect(blocked).toMatchObject({ ok: false, error: 'Forbidden filter' });

    // id is allowed by the guard, so it must stay in the list and stay usable.
    expect(unknown.error).toContain('id,');
    const byId = await command('filter-id', { operation: 'list', resource: 'time_blocks', filters: { id: '00000000-0000-0000-0000-000000000000' }, limit: 1 });
    expect(byId).toMatchObject({ ok: true, records: [] });
  });

  it('SEC-03: an empty payload summarises today in America/Sao_Paulo with zero totals', async () => {
    const implicit = await command('caixa-empty', { operation: 'caixa_summary' });
    expect(implicit).toEqual({
      ok: true, date: day, timezone: 'America/Sao_Paulo', from: day, to: day,
      entradas: 0, saidas: 0, saldo: 0, count_entradas: 0, count_saidas: 0,
      records: [], truncated: false
    });
    const explicit = await command('caixa-empty-object', { operation: 'caixa_summary', data: {} });
    expect(explicit).toEqual(implicit);
  });

  it('SEC-03: an explicit date sums only that day of the run workspace', async () => {
    await reset();
    await add('entrada', 100.5, d1, ws, 'Receita A');
    await add('entrada', 4.5, d1, ws, 'Receita B');
    await add('saida', 30, d1, ws, 'Despesa A');
    await add('entrada', 999, d1, otherWs, 'Foreign receita');
    await add('saida', 111, d1, otherWs, 'Foreign despesa');

    const res = await command('caixa-date', { operation: 'caixa_summary', data: { date: d1 } });
    expect(res).toEqual({
      ok: true, date: d1, timezone: 'America/Sao_Paulo', from: d1, to: d1,
      entradas: 105, saidas: 30, saldo: 75, count_entradas: 2, count_saidas: 1,
      records: expect.any(Array), truncated: false
    });
    expect(res.records).toHaveLength(3);
    expect(res.records.map((r: { tipo: string }) => r.tipo).sort()).toEqual(['entrada', 'entrada', 'saida']);
    expect(res.records.every((r: { data: string }) => r.data === d1)).toBe(true);
    expect(res.records[0]).toEqual({
      id: expect.any(String), data: d1, tipo: expect.any(String), descricao: expect.any(String),
      valor: expect.any(Number), forma_pagamento: 'pix', origem_destino: null
    });
    // The foreign workspace contributed nothing.
    expect(res.records.map((r: { descricao: string }) => r.descricao)).not.toContain('Foreign receita');
    expect(res.records.reduce((sum: number, r: { valor: number }) => sum + r.valor, 0)).toBe(135);
  });

  it('SEC-03: a from/to range spans both bounds and ignores days outside it', async () => {
    await reset();
    await add('entrada', 50, d2, ws, 'Receita C');
    await add('saida', 10, d2, ws, 'Despesa B');
    await add('saida', 5, d3, ws, 'Despesa outside');

    const window = await command('caixa-range', { operation: 'caixa_summary', data: { from: d1, to: d2 } });
    expect(window).toEqual({
      ok: true, date: null, timezone: 'America/Sao_Paulo', from: d1, to: d2,
      entradas: 155, saidas: 40, saldo: 115, count_entradas: 3, count_saidas: 2,
      records: expect.any(Array), truncated: false
    });
    expect(window.records).toHaveLength(5);
    expect(window.records.every((r: { data: string }) => r.data === d1 || r.data === d2)).toBe(true);

    const inclusive = await command('caixa-range-all', { operation: 'caixa_summary', data: { from: d1, to: d3 } });
    expect(inclusive).toMatchObject({ ok: true, from: d1, to: d3, entradas: 155, saidas: 45, saldo: 110, count_entradas: 3, count_saidas: 3 });
    expect(inclusive.records).toHaveLength(6);

    const single = await command('caixa-range-same-day', { operation: 'caixa_summary', data: { from: d2, to: d2 } });
    expect(single).toMatchObject({ ok: true, date: d2, from: d2, to: d2, entradas: 50, saidas: 10, saldo: 40 });
  });

  it('SEC-05: refuses every payload that is not {}, a date or a from/to pair', async () => {
    const refused: unknown[] = [
      { resource: 'pj_caixa_transacoes' },
      { operation: 'list' },
      { date: d1, from: d1 },
      { from: d1 },
      { to: d1 },
      { date: d1, extra: 'x' },
      { from: d1, to: d2, extra: 'x' },
      { date: '05/03/2019' },
      { date: '2019-02-30' },
      { date: 20190305 },
      { date: null },
      { from: d1, to: null },
      { workspace_id: otherWs },
      '2019-03-05',
      42
    ];
    for (const [i, data] of refused.entries()) {
      const res = await command(`caixa-refuse-${i}`, { operation: 'caixa_summary', data });
      expect(res, `payload #${i} ${JSON.stringify(data)}`).toMatchObject({
        ok: false, error: 'caixa_summary accepts only date or from/to'
      });
    }
    const reversed = await command('caixa-refused-reversed', { operation: 'caixa_summary', data: { from: d2, to: d1 } });
    expect(reversed).toMatchObject({ ok: false, error: 'caixa_summary from must not be after to' });
  });

  it('SEC-03: scope follows the run workspace in both directions', async () => {
    const theirs = await command('caixa-other-ws', { operation: 'caixa_summary', data: { date: d1 } }, otherRun, other);
    expect(theirs).toEqual({
      ok: true, date: d1, timezone: 'America/Sao_Paulo', from: d1, to: d1,
      entradas: 999, saidas: 111, saldo: 888, count_entradas: 1, count_saidas: 1,
      records: expect.any(Array), truncated: false
    });
    expect(theirs.records).toHaveLength(2);
    expect(theirs.records.every((r: { descricao: string }) => r.descricao.startsWith('Foreign'))).toBe(true);

    // The same day through our own run still never sees the other workspace.
    const ours = await command('caixa-our-ws', { operation: 'caixa_summary', data: { date: d1 } });
    expect(ours).toMatchObject({ entradas: 105, saidas: 30, saldo: 75, count_entradas: 2, count_saidas: 1 });
    expect(ours.records).toHaveLength(3);
  });

  it('SEC-03: totals cover every matching row while records stop at the earliest 100', async () => {
    await reset();
    await db.query(`INSERT INTO pj_caixa_transacoes(workspace_id,created_by,tipo,descricao,valor,data,forma_pagamento)
      SELECT $1,$2, CASE WHEN n%2=1 THEN 'entrada' ELSE 'saida' END,'Bulk '||n,
             CASE WHEN n%2=1 THEN 10 ELSE 4 END,$3::date,'pix'
      FROM generate_series(1,150) n`, [ws, actor, d4]);
    await db.query(`INSERT INTO pj_caixa_transacoes(workspace_id,created_by,tipo,descricao,valor,data,forma_pagamento)
      SELECT $1,$2,'entrada','Foreign bulk '||n,999,$3::date,'pix'
      FROM generate_series(1,20) n`, [otherWs, actor, d4]);

    const res = await command('caixa-large', { operation: 'caixa_summary', data: { date: d4 } });
    expect(res.ok).toBe(true);
    expect(res.records).toHaveLength(100);
    expect(res.truncated).toBe(true);
    // 150 rows matched, only 100 came back: totals are not the page total.
    expect(res.count_entradas).toBe(75);
    expect(res.count_saidas).toBe(75);
    expect(res.count_entradas + res.count_saidas).toBe(150);
    expect(res.entradas).toBe(750);
    expect(res.saidas).toBe(300);
    expect(res.saldo).toBe(450);

    await reset();
    const expected = await db.query(
      'SELECT id::text FROM pj_caixa_transacoes WHERE workspace_id=$1 AND data=$2 ORDER BY data,id LIMIT 100',
      [ws, d4]
    );
    expect(res.records.map((r: { id: string }) => r.id)).toEqual(expected.rows.map((r: { id: string }) => r.id));
    const sorted = [...res.records].sort((a: { data: string; id: string }, b: { data: string; id: string }) =>
      a.data < b.data ? -1 : a.data > b.data ? 1 : a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
    expect(res.records).toEqual(sorted);
  });

  it('SEC-03: a summary mutates no caixa row and still leaves an audit entry', async () => {
    await reset();
    const before = await db.query('SELECT id,tipo,descricao,valor,data,forma_pagamento,updated_at FROM pj_caixa_transacoes ORDER BY id');
    expect(before.rows.length).toBeGreaterThan(100);

    const res = await command('caixa-read-only', { operation: 'caixa_summary', data: { date: d4 } });
    expect(res.ok).toBe(true);

    await reset();
    const after = await db.query('SELECT id,tipo,descricao,valor,data,forma_pagamento,updated_at FROM pj_caixa_transacoes ORDER BY id');
    expect(after.rows).toEqual(before.rows);
    expect(after.rows).toHaveLength(before.rows.length);

    await reset();
    const audit = await db.query('SELECT command,result FROM business_ai_actions WHERE run_id=$1 AND call_id=$2', [run, 'caixa-read-only']);
    expect(audit.rows).toHaveLength(1);
    expect(audit.rows[0].command).toEqual({ operation: 'caixa_summary', data: { date: d4 } });
    expect(audit.rows[0].result).toEqual(res);
  });

  it('SEC-03: the direct function is read-only, scoped and records nothing itself', async () => {
    await reset();
    const before = await db.query('SELECT count(*)::int AS n, COALESCE(sum(valor),0) AS total FROM pj_caixa_transacoes');
    const actionsBefore = (await db.query('SELECT count(*)::int AS n FROM business_ai_actions')).rows[0].n;

    const ours = await direct({ date: d1 }, run);
    expect(ours).toMatchObject({ ok: true, entradas: 105, saidas: 30, saldo: 75 });

    // service_role bypasses RLS, so only the run's own workspace predicate stops leakage.
    const theirs = await direct({ date: d1 }, otherRun, other);
    expect(theirs).toMatchObject({ ok: true, entradas: 999, saidas: 111 });

    await reset();
    const after = await db.query('SELECT count(*)::int AS n, COALESCE(sum(valor),0) AS total FROM pj_caixa_transacoes');
    expect(after.rows).toEqual(before.rows);
    // No audit row either: business_ai_command owns the trail, the summary only reads.
    expect((await db.query('SELECT count(*)::int AS n FROM business_ai_actions')).rows[0].n).toBe(actionsBefore);

    // A foreign run row is refused before any read happens.
    await reset();
    await db.query("SELECT set_config('request.jwt.claims',$1,false)", [JSON.stringify({ sub: actor, role: 'authenticated' })]);
    await db.query('SET ROLE service_role');
    await expect(db.query('SELECT business_ai_caixa_summary(r,$1) FROM business_ai_runs r WHERE r.id=$2', [{ date: d1 }, otherRun]))
      .rejects.toMatchObject({ code: '42501' });
  });

  it('SEC-05: replay is stable, a conflicting command is refused, and the run guards hold', async () => {
    const first = await command('caixa-dedup', { operation: 'caixa_summary', data: { date: d1 } });
    const again = await command('caixa-dedup', { operation: 'caixa_summary', data: { date: d1 } });
    expect(again).toEqual(first);
    await reset();
    expect((await db.query('SELECT count(*)::int AS n FROM business_ai_actions WHERE run_id=$1 AND call_id=$2', [run, 'caixa-dedup'])).rows[0].n).toBe(1);
    await expect(command('caixa-dedup', { operation: 'caixa_summary', data: { date: d2 } })).rejects.toThrow('Idempotency key conflict');

    await expect(command('caixa-foreign-actor', { operation: 'caixa_summary' }, run, other)).rejects.toMatchObject({ code: '42501' });

    await reset();
    await db.query("UPDATE workspace_members SET role='member' WHERE workspace_id=$1 AND user_id=$2", [ws, actor]);
    await expect(command('caixa-not-admin')).rejects.toMatchObject({ code: '42501' });
    await reset();
    await db.query("UPDATE workspace_members SET role='owner' WHERE workspace_id=$1 AND user_id=$2", [ws, actor]);

    await reset();
    await db.query("UPDATE business_ai_runs SET status='completed' WHERE id=$1", [run]);
    await expect(command('caixa-inactive')).rejects.toMatchObject({ code: '42501' });
    await reset();
    await db.query("UPDATE business_ai_runs SET status='running' WHERE id=$1", [run]);

    // Grants and ownership follow the daily_pending pattern.
    await reset();
    expect((await db.query("SELECT pg_get_userbyid(proowner) AS owner FROM pg_proc WHERE proname='business_ai_caixa_summary'")).rows).toEqual([{ owner: 'authenticated' }]);
    const privs = (await db.query(`SELECT
      has_function_privilege('anon',$$public.business_ai_caixa_summary(public.business_ai_runs,jsonb)$$,'EXECUTE') AS anon,
      has_function_privilege('authenticated',$$public.business_ai_caixa_summary(public.business_ai_runs,jsonb)$$,'EXECUTE') AS authenticated,
      has_function_privilege('service_role',$$public.business_ai_caixa_summary(public.business_ai_runs,jsonb)$$,'EXECUTE') AS service_role`)).rows[0];
    expect(privs).toEqual({ anon: false, authenticated: true, service_role: true });
  });
});
