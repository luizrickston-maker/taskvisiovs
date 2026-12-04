import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Client } from 'pg';
import { scratchUrl } from './connection';

const actor = '10000000-0000-4000-8000-00000000be01';
const other = '10000000-0000-4000-8000-00000000be02';
const mateus = '10000000-0000-4000-8000-00000000be03';
const ws = '20000000-0000-4000-8000-00000000be01';
const otherWs = '20000000-0000-4000-8000-00000000be02';
const team = '30000000-0000-4000-8000-00000000be01';

// The shared contract fixed in tasks.md: both lots depend on this exact text.
const REFUSED_NAME = 'Field assigned_to on project_tasks expects a UUID id; use list to obtain it before writing.';
const REFUSED_ID = 'Field id on project_tasks expects a UUID id; use list to obtain it before writing.';
const REFUSED_SETTLE_ID = 'Field id on client_charges expects a UUID id; use list to obtain it before writing.';
const REFUSED_PROCESS_ID = 'Field process_id on business_processes expects a UUID id; use list to obtain it before writing.';
const REFUSED_ASSIGNEE = 'Field assigned_to_user_id on corporate_team expects a UUID id; use list to obtain it before writing.';

let db: Client;
let run: string;
let otherRun: string;
/** Titles of every project_task this file created, used for the tenant check. */
const ourTitles: string[] = [];

const reset = () => db.query('RESET ROLE');

async function command(call: string, value: unknown, runId = run, user = actor) {
  await reset();
  await db.query('SET ROLE service_role');
  return (await db.query('SELECT business_ai_delegate($1,$2,$3,$4) AS result', [user, runId, call, value])).rows[0].result;
}

/** The manager must never see PostgreSQL's raw cast error. */
function expectActionable(result: { ok?: boolean; code?: string; error?: string }, error: string) {
  expect(result).toMatchObject({ ok: false, code: 'P0001', error });
  // Locale-independent on purpose: this PostgreSQL reports a cast failure in
  // pt-BR (`sintaxe de entrada é inválida para tipo uuid`), so an English
  // substring check would never discriminate. The SQLSTATE does.
  expect(result.code).not.toBe('22P02');
}

async function countTasks(title: string) {
  await reset();
  return (await db.query('SELECT count(*)::int AS n FROM project_tasks WHERE title=$1', [title])).rows[0].n;
}

beforeAll(async () => {
  db = new Client({ connectionString: scratchUrl() });
  await db.connect();
  await db.query('INSERT INTO auth.users(id,email) VALUES($1,$2),($3,$4),($5,$6)', [
    actor, 'reliability-a@test.local', other, 'reliability-b@test.local', mateus, 'mateus.reliability@test.local'
  ]);
  await db.query('INSERT INTO workspaces(id,name,owner_user_id) VALUES($1,$2,$3),($4,$5,$6)', [
    ws, 'Reliability', actor, otherWs, 'Reliability other', other
  ]);
  await db.query("INSERT INTO workspace_members(workspace_id,user_id,role) VALUES($1,$2,'owner'),($3,$4,'owner') ON CONFLICT DO NOTHING", [ws, actor, otherWs, other]);
  // Mateus is a real collaborator: a workspace member and a team record.
  await db.query("INSERT INTO workspace_members(workspace_id,user_id,role) VALUES($1,$2,'member') ON CONFLICT DO NOTHING", [ws, mateus]);
  await db.query('INSERT INTO corporate_team(id,user_id,name,role,workspace_id,member_user_id,is_active) VALUES($1,$2,$3,$4,$5,$6,true)', [
    team, actor, 'Mateus', 'editor', ws, mateus
  ]);
  run = (await db.query("INSERT INTO business_ai_runs(workspace_id,actor_id,request_key,channel,input) VALUES($1,$2,'reliability-test','app','test') RETURNING id", [ws, actor])).rows[0].id;
  otherRun = (await db.query("INSERT INTO business_ai_runs(workspace_id,actor_id,request_key,channel,input) VALUES($1,$2,'reliability-other','app','test') RETURNING id", [otherWs, other])).rows[0].id;
});

afterAll(async () => {
  await reset();
  await db.query('DELETE FROM project_tasks WHERE workspace_id=ANY($1::uuid[])', [[ws, otherWs]]);
  await db.query('DELETE FROM projects WHERE workspace_id=ANY($1::uuid[])', [[ws, otherWs]]);
  await db.query('DELETE FROM corporate_team WHERE workspace_id=ANY($1::uuid[])', [[ws, otherWs]]);
  await db.query('DELETE FROM business_ai_runs WHERE workspace_id=ANY($1::uuid[])', [[ws, otherWs]]);
  await db.query('DELETE FROM workspaces WHERE id=ANY($1::uuid[])', [[ws, otherWs]]);
  await db.query('DELETE FROM auth.users WHERE id=ANY($1::uuid[])', [[actor, other, mateus]]);
  await db.end();
});

describe('business AI write reliability', () => {
  it('REL-01: a name in a uuid column is refused with an actionable message, not a driver error', async () => {
    const title = 'Tarefa do Mateus';
    ourTitles.push(title);
    const res = await command('rel01-create-name', {
      operation: 'create', resource: 'project_tasks',
      data: { title, assigned_to: 'Mateus' }
    });

    expectActionable(res, REFUSED_NAME);
    // Nothing was written and nothing escaped as a driver error.
    expect(await countTasks(title)).toBe(0);

    // The refusal is recorded like any other action result.
    await reset();
    const audit = await db.query('SELECT command,result FROM business_ai_actions WHERE run_id=$1 AND call_id=$2', [run, 'rel01-create-name']);
    expect(audit.rows).toHaveLength(1);
    expect(audit.rows[0].command).toEqual({ operation: 'create', resource: 'project_tasks', data: { title, assigned_to: 'Mateus' } });
    expect(audit.rows[0].result).toEqual(res);
  });

  it('REL-01: a malformed id is refused on update and on delete', async () => {
    const upd = await command('rel01-update-bad-id', {
      operation: 'update', resource: 'project_tasks', id: 'Mateus', data: { title: 'novo titulo' }
    });
    expectActionable(upd, REFUSED_ID);

    const del = await command('rel01-delete-bad-id', { operation: 'delete', resource: 'project_tasks', id: 'Mateus' });
    expectActionable(del, REFUSED_ID);

    // The message names the resource, not only the column.
    const otherRes = await command('rel01-update-bad-id-other', {
      operation: 'update', resource: 'projects', id: 'not-a-uuid', data: { project: 'x' }
    });
    expectActionable(otherRes, 'Field id on projects expects a UUID id; use list to obtain it before writing.');

    // A refused delete leaves the record alone.
    expect(await countTasks('Tarefa do Mateus')).toBe(0);
  });

  it('REL-01: a malformed value on update is refused before PostgreSQL casts it', async () => {
    const title = 'Atualizacao com nome';
    ourTitles.push(title);
    const created = await command('rel01-setup-for-update', {
      operation: 'create', resource: 'project_tasks', data: { title }
    });
    expect(created.ok).toBe(true);
    const id = created.record.id;

    const res = await command('rel01-update-name', {
      operation: 'update', resource: 'project_tasks', id, data: { assigned_to: 'Mateus' }
    });
    expectActionable(res, REFUSED_NAME);

    await reset();
    const row = (await db.query('SELECT assigned_to FROM project_tasks WHERE id=$1', [id])).rows[0];
    expect(row.assigned_to).toBeNull();
  });

  it('REL-01: a well-formed uuid still writes and updates untouched', async () => {
    const title = 'Atribuida ao Mateus';
    ourTitles.push(title);
    const created = await command('rel01-valid-create', {
      operation: 'create', resource: 'project_tasks', data: { title, assigned_to: mateus }
    });
    expect(created).toMatchObject({ ok: true, operation: 'create' });
    expect(created.record.assigned_to).toBe(mateus);
    expect(created.record.workspace_id).toBe(ws);
    expect(created.record.user_id).toBe(actor);
    const id = created.record.id;

    const updated = await command('rel01-valid-update', {
      operation: 'update', resource: 'project_tasks', id, data: { title: `${title} v2`, priority: 1 }
    });
    expect(updated).toMatchObject({ ok: true, operation: 'update' });
    expect(updated.record.assigned_to).toBe(mateus);

    const deleted = await command('rel01-valid-delete', { operation: 'delete', resource: 'project_tasks', id });
    expect(deleted).toMatchObject({ ok: true, operation: 'delete' });
    expect(deleted.record.id).toBe(id);

    await reset();
    expect((await db.query('SELECT count(*)::int AS n FROM project_tasks WHERE id=$1', [id])).rows[0].n).toBe(0);
  });

  it('REL-01: Unknown field, Forbidden field and the FK check keep their wording', async () => {
    const unknown = await command('rel01-unknown-field', {
      operation: 'create', resource: 'project_tasks',
      data: { title: 'x', zz_reliability_not_a_column: 'red' }
    });
    expect(unknown).toMatchObject({ ok: false, code: 'P0001', error: 'Unknown field: zz_reliability_not_a_column' });

    const forbidden = await command('rel01-forbidden-field', {
      operation: 'create', resource: 'project_tasks',
      data: { title: 'x', workspace_id: otherWs }
    });
    expect(forbidden).toMatchObject({ ok: false, code: 'P0001', error: 'Forbidden field: workspace_id' });

    // A well-formed uuid reaches the FK check untouched, which is the point of
    // the new guard: only malformed values are stopped earlier.
    const foreign = await command('rel01-foreign-project', {
      operation: 'create', resource: 'projects',
      data: { project: 'Foreign project', task: 'Scope', priority: 3, status: 'todo' }
    }, otherRun, other);
    expect(foreign.ok).toBe(true);

    const fk = await command('rel01-foreign-fk', {
      operation: 'create', resource: 'project_tasks',
      data: { title: 'x', project_id: foreign.record.id }
    });
    // The foreign project is not visible under RLS, so the target lookup
    // returns null and the FK check refuses before the workspace comparison
    // would ever run. Either way the point holds: a well-formed uuid reaches
    // the FK check untouched and no driver error escapes.
    expect(fk).toMatchObject({ ok: false, code: 'P0001', error: 'Referenced record not accessible' });
    expect(JSON.stringify(fk)).not.toContain('invalid input syntax');
  });

  it('REL-02: after the refusal the model lists the team and writes the real id', async () => {
    const refused = await command('rel02-refuse', {
      operation: 'create', resource: 'project_tasks',
      data: { title: 'Primeira tentativa', assigned_to: 'Mateus' }
    });
    expectActionable(refused, REFUSED_NAME);

    // The message says "use list": the model looks the id up in the next round.
    const listed = await command('rel02-list-team', { operation: 'list', resource: 'corporate_team' });
    expect(listed.ok).toBe(true);
    const member = listed.records.find((record: { member_user_id?: string }) => record.member_user_id === mateus);
    expect(member, `corporate_team records: ${JSON.stringify(listed.records)}`).toBeTruthy();
    expect(member.name).toBe('Mateus');

    const title = 'Recriada com o id real';
    ourTitles.push(title);
    const created = await command('rel02-create', {
      operation: 'create', resource: 'project_tasks',
      data: { title, assigned_to: member.member_user_id }
    });
    expect(created).toMatchObject({ ok: true, operation: 'create' });
    expect(created.record.assigned_to).toBe(mateus);

    await reset();
    const row = (await db.query('SELECT assigned_to,workspace_id FROM project_tasks WHERE id=$1', [created.record.id])).rows[0];
    expect(row).toEqual({ assigned_to: mateus, workspace_id: ws });
  });

  it('REL-01: the refusal does not depend on the workspace and leaks no foreign data', async () => {
    const theirs = await command('rel01-other-ws-refuse', {
      operation: 'create', resource: 'project_tasks',
      data: { title: 'Tarefa deles', assigned_to: 'Mateus' }
    }, otherRun, other);
    expectActionable(theirs, REFUSED_NAME);
    // The message carries no identifier of any tenant.
    expect(theirs.error).not.toMatch(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i);
    expect(await countTasks('Tarefa deles')).toBe(0);

    const theirsList = await command('rel01-other-ws-list', { operation: 'list', resource: 'project_tasks' }, otherRun, other);
    expect(theirsList.ok).toBe(true);
    expect(theirsList.records.every((record: { title: string }) => !ourTitles.includes(record.title))).toBe(true);

    const ours = await command('rel01-our-list', { operation: 'list', resource: 'project_tasks' });
    expect(ours.ok).toBe(true);
    expect(ours.records.some((record: { title: string }) => record.title === 'Tarefa deles')).toBe(false);
    expect(ours.records.some((record: { title: string }) => record.title === 'Primeira tentativa')).toBe(false);
  });

  it('REL-01: a workflow cast names the column and the resource', async () => {
    const settle = await command('rel01-workflow-settle', {
      operation: 'workflow', workflow: 'settle_charge', data: { id: 'Marketing', amount: 10 }
    });
    expectActionable(settle, REFUSED_SETTLE_ID);

    const delegate = await command('rel01-workflow-delegate', {
      operation: 'workflow', workflow: 'delegate_process', data: { process_id: 'Mateus', assigned_to_user_id: mateus }
    });
    expectActionable(delegate, REFUSED_PROCESS_ID);

    const assignee = await command('rel01-workflow-assignee', {
      operation: 'workflow', workflow: 'delegate_process',
      data: { process_id: '00000000-0000-4000-8000-000000000001', assigned_to_user_id: 'Mateus' }
    });
    expectActionable(assignee, REFUSED_ASSIGNEE);
  });

  it('REL-01: a non-uuid column keeps its own type message instead of a UUID hint', async () => {
    const numeric = await command('rel01-numeric-column', {
      operation: 'create', resource: 'pj_caixa_transacoes',
      data: { tipo: 'entrada', descricao: 'x', valor: 'abc' }
    });
    expect(numeric.ok).toBe(false);
    expect(numeric.code).toBe('22P02');
    expect(numeric.error).not.toContain('UUID');
  });

  it('REL-01: an integration cast never escapes as a driver error', async () => {
    await reset();
    await db.query('SET ROLE service_role');
    const attempt = db.query('SELECT business_ai_prepare_integration($1,$2,$3,$4,$5) AS result', [
      run, 'rel01-integration',
      { function_name: 'create-client-charge', data: { client_id: 'Marketing', descricao: 'x', valor: 1, due_date: '2026-12-04' } },
      'a'.repeat(64), 'b'.repeat(64)
    ]);
    await expect(attempt).rejects.toThrow(
      'Field client_id on create-client-charge expects a UUID id; use list to obtain it before writing.'
    );
  });
});
