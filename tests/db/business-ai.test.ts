import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Client } from 'pg';
import { scratchUrl } from './connection';

const actor = '10000000-0000-4000-8000-00000000ba01';
const other = '10000000-0000-4000-8000-00000000ba02';
const ws = '20000000-0000-4000-8000-00000000ba01';
const otherWs = '20000000-0000-4000-8000-00000000ba02';
let db: Client;
let run: string;
let created: string;
async function role(name: string, user = actor) {
 await db.query('RESET ROLE');
 await db.query("SELECT set_config('request.jwt.claims',$1,false)", [JSON.stringify({ sub: user, role: name })]);
 await db.query(`SET ROLE ${name}`);
}
async function command(call: string, value: unknown) {
 await role('service_role');
 const result = await db.query('SELECT public.business_ai_delegate($1,$2,$3,$4) AS result', [actor, run, call, value]);
 return result.rows[0].result;
}
beforeAll(async () => {
 db = new Client({ connectionString: scratchUrl() }); await db.connect();
 await db.query('INSERT INTO auth.users(id,email) VALUES($1,$2),($3,$4)', [actor,'ai-admin@test.local',other,'ai-other@test.local']);
 await db.query('INSERT INTO workspaces(id,name,owner_user_id) VALUES($1,$2,$3),($4,$5,$6)', [ws,'AI workspace',actor,otherWs,'Other AI',other]);
 await db.query("INSERT INTO workspace_members(workspace_id,user_id,role) VALUES($1,$2,'owner'),($3,$4,'owner') ON CONFLICT DO NOTHING", [ws,actor,otherWs,other]);
 const result = await db.query("INSERT INTO business_ai_runs(workspace_id,actor_id,request_key,channel,input) VALUES($1,$2,'test','app','test') RETURNING id", [ws,actor]);
 run = result.rows[0].id;
});
afterAll(async () => { await db.query('RESET ROLE'); await db.end(); });

describe('business AI database authorization', () => {
 it('AUTO-01 creates an enterprise project with server-owned identity', async () => {
   const result = await command('create', { operation:'create', resource:'projects', data:{ project:'AI created', task:'Scope', priority:3, status:'todo' } });
   expect(result.ok).toBe(true); expect(result.record.is_corporate).toBe(true);
   await db.query('RESET ROLE');
   const rows = await db.query('SELECT id,workspace_id,user_id FROM projects WHERE project=$1',['AI created']);
   expect(rows.rows).toHaveLength(1); expect(rows.rows[0].workspace_id).toBe(ws); expect(rows.rows[0].user_id).toBe(actor);
   created = rows.rows[0].id;
   expect(result.record.id).toBe(created);
 });
 it('AUTO-03 returns a recorded creation without creating twice', async () => {
   const result = await command('create', { operation:'create', resource:'projects', data:{ project:'AI created', task:'Scope', priority:3, status:'todo' } });
   expect(result.ok).toBe(true);
   await db.query('RESET ROLE');
   expect((await db.query('SELECT count(*)::int AS n FROM projects WHERE project=$1',['AI created'])).rows[0].n).toBe(1);
 });
 it('AUTO-02 rejects secrets and identity overrides', async () => {
   expect((await command('secret',{operation:'list',resource:'ai_api_keys'})).ok).toBe(false);
   expect((await command('spoof',{operation:'create',resource:'projects',data:{project:'spoof',workspace_id:otherWs}})).ok).toBe(false);
 });
 it('AUTO-02 refuses a foreign-workspace FK', async () => {
   await db.query('RESET ROLE');
   const c = await db.query("INSERT INTO clients(workspace_id,name) VALUES($1,'Foreign client') RETURNING id",[otherWs]);
   const result = await command('foreign',{operation:'create',resource:'briefings',data:{title:'Invalid',client_id:c.rows[0].id}});
   expect(result.ok).toBe(false);
   await db.query('RESET ROLE');
   expect((await db.query("SELECT count(*)::int AS n FROM briefings WHERE title='Invalid'")).rows[0].n).toBe(0);
 });
 it('AUTO-01 lists stable identifiers and protects business classification', async()=>{
   const result=await command('list',{operation:'list',resource:'projects'});
   expect(result.records.find((r:any)=>r.id===created)?.project).toBe('AI created');
   expect((await command('personal',{operation:'update',resource:'projects',id:created,data:{is_corporate:false}})).ok).toBe(false);
 });
 it('AUTO-01 updates and deletes by exact id and records actual results', async () => {
   expect((await command('update',{operation:'update',resource:'projects',id:created,data:{status:'done'}})).record.status).toBe('done');
   expect((await command('delete',{operation:'delete',resource:'projects',id:created})).ok).toBe(true);
   await db.query('RESET ROLE');
   expect((await db.query('SELECT id FROM projects WHERE id=$1',[created])).rowCount).toBe(0);
 });
 it('AUTO-02 applies RLS rather than service-role bypass', async () => {
   await role('service_role');
   await expect(db.query('SELECT business_ai_delegate($1,$2,$3,$4)',[other,run,'other',{operation:'list',resource:'clients'}])).rejects.toMatchObject({code:'42501'});
   await role('authenticated');
   await expect(db.query('SELECT business_ai_delegate($1,$2,$3,$4)',[actor,run,'raw',{operation:'catalog'}])).rejects.toMatchObject({code:'42501'});
 });
 it('TG-01 consumes hashed pairing exactly once and revokes links', async () => {
   await role('authenticated');
   await db.query('SELECT business_ai_pair($1,$2)',[ws,'a'.repeat(64)]);
   await expect(db.query('SELECT * FROM business_ai_pairing_codes')).rejects.toMatchObject({code:'42501'});
   await role('service_role');
   const result = await db.query('SELECT business_ai_consume_pair($1,$2,$3) AS result',['a'.repeat(64),'123','123']);
   expect(result.rows[0].result.actor_id).toBe(actor);
   await expect(db.query('SELECT business_ai_consume_pair($1,$2,$3)',['a'.repeat(64),'123','123'])).rejects.toThrow('Invalid or expired code');
   await role('authenticated'); await db.query('SELECT business_ai_revoke($1)',[ws]);
   await role('service_role'); expect((await db.query('SELECT * FROM business_ai_channel_links WHERE actor_id=$1',[actor])).rowCount).toBe(0);
 });
});
