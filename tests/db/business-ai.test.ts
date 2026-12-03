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
afterAll(async () => {
 await db.query('RESET ROLE');
 await db.query('DELETE FROM workspaces WHERE id=ANY($1::uuid[])',[[ws,otherWs]]);
 await db.query('DELETE FROM auth.users WHERE id=ANY($1::uuid[])',[[actor,other]]);
 await db.end();
});

describe('business AI database authorization', () => {
 it('keeps executor ownership under authenticated without granting schema creation',async()=>{
   await db.query('RESET ROLE');
   const owners=await db.query("SELECT pg_get_userbyid(proowner) AS owner FROM pg_proc WHERE proname IN ('business_ai_command','business_ai_workflow')");
   expect(owners.rows).toEqual([{owner:'authenticated'},{owner:'authenticated'}]);
   expect((await db.query("SELECT has_schema_privilege('authenticated','public','CREATE') AS allowed")).rows[0].allowed).toBe(false);
 });
 it('AUTO-01 discovers the catalog and field schemas before operating',async()=>{
   const catalog=await command('catalog',{operation:'catalog'});
   expect(catalog.ok).toBe(true);expect(catalog.resources.projects).toBe('Projetos empresariais');
   const schema=await command('describe-project',{operation:'describe',resource:'projects'});
   expect(schema.ok).toBe(true);
   expect(schema.schema.find((field:any)=>field.field==='project')).toMatchObject({type:'text',required:true,writable:true});
   expect(schema.schema.find((field:any)=>field.field==='id').writable).toBe(false);
   expect(schema.operations).toEqual(['list','create','update','delete']);
 });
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
 it('TG-01 rejects an expired pairing code without creating a link',async()=>{
   await role('authenticated');await db.query('SELECT business_ai_pair($1,$2)',[ws,'f'.repeat(64)]);
   await db.query('RESET ROLE');await db.query("UPDATE business_ai_pairing_codes SET expires_at=now()-interval '1 second' WHERE code_hash=$1",['f'.repeat(64)]);
   await role('service_role');
   await expect(db.query('SELECT business_ai_consume_pair($1,$2,$3)',['f'.repeat(64),'456','456'])).rejects.toThrow('Invalid or expired code');
   expect((await db.query("SELECT count(*)::int AS n FROM business_ai_channel_links WHERE sender_id='456'")).rows[0].n).toBe(0);
 });
 it('AUTO-02 delegates external functions with one-use function/body-bound tickets',async()=>{
   await db.query('RESET ROLE');
   const client=(await db.query("INSERT INTO clients(workspace_id,name) VALUES($1,'Bound client') RETURNING id",[ws])).rows[0].id;
   await role('service_role');
   const args=[run,'integration1',{operation:'integration',function_name:'create-client-charge',data:{client_id:client}},'b'.repeat(64),'c'.repeat(64)];
   const first=(await db.query('SELECT business_ai_prepare_integration($1,$2,$3,$4,$5) AS r',args)).rows[0].r;
   expect(first.execute).toBe(true);
   const second=(await db.query('SELECT business_ai_prepare_integration($1,$2,$3,$4,$5) AS r',args)).rows[0].r;
   expect(second.execute).toBe(false);expect(second.result.pending).toBe(true);
   await expect(db.query('SELECT business_ai_consume_ticket($1,$2,$3)',['b'.repeat(64),'create-collaborator','c'.repeat(64)])).rejects.toThrow('Invalid delegation ticket');
   await expect(db.query('SELECT business_ai_consume_ticket($1,$2,$3)',['b'.repeat(64),'create-client-charge','d'.repeat(64)])).rejects.toThrow('Invalid delegation ticket');
   const identity=(await db.query('SELECT business_ai_consume_ticket($1,$2,$3) AS r',['b'.repeat(64),'create-client-charge','c'.repeat(64)])).rows[0].r;
   expect(identity).toEqual({actor_id:actor,workspace_id:ws});
   await expect(db.query('SELECT business_ai_consume_ticket($1,$2,$3)',['b'.repeat(64),'create-client-charge','c'.repeat(64)])).rejects.toThrow('Invalid delegation ticket');
 });
 it('AUTO-02 rejects integration targets from another workspace',async()=>{
   await db.query('RESET ROLE');
   const client=(await db.query("INSERT INTO clients(workspace_id,name) VALUES($1,'Other integration client') RETURNING id",[otherWs])).rows[0].id;
   await role('service_role');
   await expect(db.query('SELECT business_ai_prepare_integration($1,$2,$3,$4,$5)',[run,'integration-foreign',{function_name:'create-client-charge',data:{client_id:client}},'d'.repeat(64),'e'.repeat(64)])).rejects.toThrow('Integration target outside workspace');
   await role('authenticated');
   await expect(db.query('SELECT * FROM business_ai_function_tickets')).rejects.toMatchObject({code:'42501'});
 });
 it('AUTO-01 settles a charge atomically with cash and distribution, without double payment',async()=>{
   await db.query('RESET ROLE');
   const client=(await db.query("INSERT INTO clients(workspace_id,name) VALUES($1,'Pay client') RETURNING id",[ws])).rows[0].id;
   const charge=(await db.query("INSERT INTO client_charges(workspace_id,client_id,descricao,valor,due_date) VALUES($1,$2,'Manual AI',100,'2026-12-10') RETURNING id",[ws,client])).rows[0].id;
   await db.query("INSERT INTO caixa_allocation_rules(workspace_id,label,percent,destino) VALUES($1,'Reserve',100,'Reserve')",[ws]);
   const paid=await command('settle',{operation:'workflow',workflow:'settle_charge',data:{id:charge}});
   expect(paid.ok).toBe(true);expect(paid.amount).toBe(100);
   const repeated=await command('settle-again',{operation:'workflow',workflow:'settle_charge',data:{id:charge}});
   expect(repeated.already_paid).toBe(true);
   await db.query('RESET ROLE');
   const tx=await db.query('SELECT valor FROM pj_caixa_transacoes WHERE id=$1',[paid.transaction_id]);
   expect(Number(tx.rows[0].valor)).toBe(100);
   expect((await db.query('SELECT count(*)::int AS n FROM caixa_allocations WHERE charge_id=$1',[charge])).rows[0].n).toBe(1);
   expect((await command('bad-paid',{operation:'update',resource:'client_charges',id:charge,data:{status:'pago'}})).ok).toBe(false);
 });
 it('AUTO-01 imports a complete plan with stages and tasks through the existing transaction',async()=>{
   const plan={version:'1.0',work_calendar:{feasible:true},project:{name:'Imported AI',deadline:'2026-12-30',description:'Plan'},stages:[{name:'Production',deadline:'2026-12-30',tasks:[{title:'Capture scene',estimated_hours:2,deadline:'2026-12-29'}]}]};
   const result=await command('import',{operation:'workflow',workflow:'import_project_plan',data:plan});
   expect(result.ok).toBe(true);
   await db.query('RESET ROLE');
   expect((await db.query('SELECT title FROM project_tasks WHERE project_id=$1',[result.data.project_id])).rows[0].title).toBe('Capture scene');
   expect((await db.query('SELECT name FROM project_stages WHERE project_id=$1',[result.data.project_id])).rows[0].name).toBe('Production');
 });
 it('AUTO-01 delegates a process atomically and assigns its project tasks',async()=>{
   await db.query('RESET ROLE');
   const process=(await db.query("INSERT INTO business_processes(workspace_id,name) VALUES($1,'AI process') RETURNING id",[ws])).rows[0].id;
   await db.query("INSERT INTO process_steps(process_id,title,order_index,position_x,position_y) VALUES($1,'Execute step',0,0,0)",[process]);
   const project=await command('process-project',{operation:'create',resource:'projects',data:{project:'Process project',task:'Process',status:'todo',priority:3}});
   const result=await command('delegate',{operation:'workflow',workflow:'delegate_process',data:{process_id:process,assigned_to_user_id:actor,project_id:project.record.id}});
   expect(result.ok).toBe(true);
   await db.query('RESET ROLE');
   expect((await db.query('SELECT status FROM process_instance_steps WHERE process_instance_id=$1',[result.instance_id])).rows[0].status).toBe('pending');
   expect((await db.query('SELECT assigned_to FROM project_tasks WHERE project_id=$1',[project.record.id])).rows[0].assigned_to).toBe(actor);
 });
 it('AUTO-02 rejects indirect references even when the actor administers both workspaces',async()=>{
   await db.query('RESET ROLE');
   await db.query("INSERT INTO workspace_members(workspace_id,user_id,role) VALUES($1,$2,'admin')",[otherWs,actor]);
   const foreignProcess=(await db.query("INSERT INTO business_processes(workspace_id,name) VALUES($1,'Foreign process') RETURNING id",[otherWs])).rows[0].id;
   const foreignStep=(await db.query("INSERT INTO process_steps(process_id,title,order_index,position_x,position_y) VALUES($1,'Foreign step',0,0,0) RETURNING id",[foreignProcess])).rows[0].id;
   const local=await command('local-ref-project',{operation:'create',resource:'projects',data:{project:'Local reference',task:'Test',priority:3,status:'todo'}});
   const result=await command('indirect-fk',{operation:'create',resource:'project_tasks',data:{title:'Cross workspace task',project_id:local.record.id,source_process_step_id:foreignStep}});
   expect(result.ok).toBe(false);expect(result.error).toBe('Indirect reference outside workspace');
   await db.query('RESET ROLE');
   expect((await db.query("SELECT count(*)::int AS n FROM project_tasks WHERE title='Cross workspace task'")).rows[0].n).toBe(0);
 });
});
