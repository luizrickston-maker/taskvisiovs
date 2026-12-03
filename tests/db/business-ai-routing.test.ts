import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Client } from 'pg';
import { scratchUrl } from './connection';
const actor='10000000-0000-4000-8000-00000000ba11',other='10000000-0000-4000-8000-00000000ba12';
const ws='20000000-0000-4000-8000-00000000ba11',otherWs='20000000-0000-4000-8000-00000000ba12';
let db:Client,run:string,day:string;
const reset=()=>db.query('RESET ROLE');
async function command(id:string,value:unknown={operation:'daily_pending'},user=actor){await reset();await db.query('SET ROLE service_role');return (await db.query('SELECT business_ai_delegate($1,$2,$3,$4) AS result',[user,run,id,value])).rows[0].result;}
beforeAll(async()=>{
 db=new Client({connectionString:scratchUrl()});await db.connect();
 await db.query('INSERT INTO auth.users(id,email) VALUES($1,$2),($3,$4)',[actor,'routing-a@test.local',other,'routing-b@test.local']);
 await db.query('INSERT INTO workspaces(id,name,owner_user_id) VALUES($1,$2,$3),($4,$5,$6)',[ws,'Routing',actor,otherWs,'Other routing',other]);
 run=(await db.query("INSERT INTO business_ai_runs(workspace_id,actor_id,request_key,channel,input) VALUES($1,$2,'routing-test','app','test') RETURNING id",[ws,actor])).rows[0].id;
 day=(await db.query("SELECT ((now() AT TIME ZONE 'America/Sao_Paulo')::date)::text AS day")).rows[0].day;
});
afterAll(async()=>{await reset();await db.query('DELETE FROM time_blocks WHERE user_id=ANY($1::uuid[])',[[actor,other]]);await db.query('DELETE FROM workspaces WHERE id=ANY($1::uuid[])',[[ws,otherWs]]);await db.query('DELETE FROM auth.users WHERE id=ANY($1::uuid[])',[[actor,other]]);await db.end();});
describe('business daily pending',()=>{
 it('DAY-03: empty summary has exact local date, zero totals and no invented rows',async()=>{
  expect(await command('empty')).toEqual({ok:true,date:day,timezone:'America/Sao_Paulo',total:0,truncated:false,counts:{},unscheduled_count:0,records:[]});
 });
 it('DAY-02: includes due/overdue sources and excludes done/future/foreign/personal rows',async()=>{
  await reset();
  const project=async(name:string,workspace=ws,owner=actor,corporate=true,status='todo',date:string|null=day)=>(await db.query('INSERT INTO projects(user_id,workspace_id,project,task,is_corporate,status,deadline) VALUES($1,$2,$3,$4,$5,$6,$7) RETURNING id',[owner,workspace,name,'Scope',corporate,status,date])).rows[0].id;
  const own=await project('Due project');const personal=await project('Personal',ws,actor,false);const foreign=await project('Foreign',otherWs,other);
  await project('Done',ws,actor,true,'done');await project('Future',ws,actor,true,'todo','2099-01-01');await project('Undated',ws,actor,true,'todo',null);
  await db.query(`INSERT INTO project_tasks(user_id,workspace_id,project_id,title,status,deadline) VALUES
   ($1,$2,$3,'Overdue task','todo',$4::date-1),($1,$2,$3,'Done task','done',$4),($1,$2,$5,'Personal task','todo',$4),($1,$2,$6,'Wrong parent task','todo',$4)`,[actor,ws,own,day,personal,foreign]);
  await db.query(`INSERT INTO editorial_calendar_items(user_id,workspace_id,title,due_date,status,platform,content_type) VALUES
   ($1,$2,'Editorial local today',($3::date+interval '23 hours') AT TIME ZONE 'America/Sao_Paulo','draft','instagram','post'),
   ($1,$2,'Published',now(),'published','instagram','post'),($4,$5,'Other editorial',now(),'draft','instagram','post')`,[actor,ws,day,other,otherWs]);
  await db.query(`INSERT INTO pj_contas_pagar(workspace_id,created_by,descricao,valor,data_vencimento,status) VALUES
   ($1,$2,'Unpaid bill',10,$3,'pendente'),($1,$2,'Cancelled bill',10,$3,'cancelado')`,[ws,actor,day]);
  await db.query(`INSERT INTO time_blocks(user_id,title,date,start_time,end_time,type,completed) VALUES
   ($1,'Own agenda',$2,'10:00','11:00','task',false),($3,'Other agenda',$2,'10:00','11:00','task',false),($1,'Completed agenda',$2,'11:00','12:00','task',true)`,[actor,day,other]);
  const result=await command('sources');
  expect(result.ok).toBe(true);expect(result.total).toBe(5);expect(result.unscheduled_count).toBe(1);
  expect(result.counts).toEqual({project_tasks:1,projects:1,editorial_calendar_items:1,pj_contas_pagar:1,time_blocks:1});
  expect(result.records.map((r:{title:string})=>r.title).sort()).toEqual(['Due project','Editorial local today','Overdue task','Own agenda','Unpaid bill']);
  expect(result.records[0]).toMatchObject({title:'Overdue task',bucket:'overdue'});
 });
 it('DAY-04: audit replay is stable and does not mutate business records',async()=>{
  const first=await command('dedup');await reset();const before=(await db.query('SELECT count(*)::int n FROM projects')).rows[0].n;
  const again=await command('dedup');expect(again).toEqual(first);
  await reset();expect((await db.query('SELECT count(*)::int n FROM projects')).rows[0].n).toBe(before);
  expect((await db.query('SELECT count(*)::int n FROM business_ai_actions WHERE run_id=$1 AND call_id=$2',[run,'dedup'])).rows[0].n).toBe(1);
  await expect(command('dedup',{operation:'daily_pending',date:'2099-01-01'})).rejects.toThrow('Idempotency key conflict');
 });
 it('DAY-01: refuses an invented resource or date filter on a fresh call id',async()=>{
  const resource=await command('fresh-resource',{operation:'daily_pending',resource:'clientes'});
  expect(resource).toMatchObject({ok:false,error:expect.stringContaining('daily_pending accepts no resource, date or filters')});
  await reset();
  const dated=await command('fresh-date',{operation:'daily_pending',date:'2099-01-01'});
  expect(dated).toMatchObject({ok:false,error:expect.stringContaining('daily_pending accepts no resource, date or filters')});
  await reset();
  expect((await db.query('SELECT count(*)::int n FROM business_ai_actions WHERE run_id=$1 AND call_id=$2',[run,'fresh-resource'])).rows[0].n).toBe(1);
 });
 it('DAY-03: limits data to 100 while retaining exact totals, sorted earliest first',async()=>{
  await reset();await db.query(`INSERT INTO project_tasks(user_id,workspace_id,title,status,deadline) SELECT $1,$2,'Batch '||n,'todo',$3::date-2 FROM generate_series(1,110) n`,[actor,ws,day]);
  const result=await command('bounded');expect(result.records).toHaveLength(100);expect(result.total).toBe(115);expect(result.counts.project_tasks).toBe(111);expect(result.truncated).toBe(true);
  expect(result.records.every((row:{title:string})=>row.title.startsWith('Batch '))).toBe(true);
 });
 it('DAY-04: rejects foreign actors, inactive runs and raw delegation; metadata has no secrets',async()=>{
  await expect(command('foreign-actor',{operation:'daily_pending'},other)).rejects.toMatchObject({code:'42501'});
  await reset();await db.query("UPDATE workspace_members SET role='member' WHERE workspace_id=$1 AND user_id=$2",[ws,actor]);
  await expect(command('revoked')).rejects.toMatchObject({code:'42501'});
  await reset();await db.query("UPDATE workspace_members SET role='owner' WHERE workspace_id=$1 AND user_id=$2",[ws,actor]);
  await reset();await db.query("SELECT set_config('request.jwt.claims',$1,false)",[JSON.stringify({sub:actor,role:'authenticated'})]);await db.query('SET ROLE authenticated');
  await expect(db.query('SELECT business_ai_delegate($1,$2,$3,$4)',[actor,run,'raw',{operation:'daily_pending'}])).rejects.toMatchObject({code:'42501'});
  await reset();await db.query("UPDATE business_ai_runs SET status='completed' WHERE id=$1",[run]);
  await expect(command('inactive')).rejects.toMatchObject({code:'42501'});
  await reset();expect((await db.query('SELECT model_trace FROM business_ai_runs WHERE id=$1',[run])).rows[0].model_trace).toEqual([]);
  expect((await db.query("SELECT pg_get_userbyid(proowner) AS owner FROM pg_proc WHERE proname='business_ai_daily_pending'")).rows[0].owner).toBe('authenticated');
 });
});
