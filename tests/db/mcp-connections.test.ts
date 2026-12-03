import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { Client } from 'pg';
import { scratchUrl } from './connection';

const A = '11111111-1111-4111-8111-111111111101';
const B = '11111111-1111-4111-8111-111111111102';
const WA = '22222222-2222-4222-8222-222222222201';
const WB = '22222222-2222-4222-8222-222222222202';
const HASH = 'a'.repeat(64);
let db: Client;
const pending = async (expires = "now() + interval '10 minutes'") => db.query(`INSERT INTO public.mcp_oauth_pending
  (state_hash,user_id,workspace_id,provider,verifier,redirect_uri,expires_at)
  VALUES ($1,$2,$3,'canva',$4,'https://app.test/auth/canva/callback',${expires})`, [HASH,A,WA,'v'.repeat(64)]);
const take = (user = A, workspace = WA) => db.query('SELECT * FROM public.mcp_take_oauth($1,$2,$3)',[HASH,user,workspace]);
const finish = () => db.query('SELECT public.mcp_finish_oauth($1,$2,$3,$4)',[HASH,A,WA,JSON.stringify({access_token:'private-token',refresh_token:'private-refresh',expires_at:new Date(Date.now()+3600000).toISOString(),tools:[{name:'search-designs'}]})]);

beforeAll(async()=>{db=new Client({connectionString:scratchUrl()});await db.connect();});
afterAll(async()=>{await db.end();});
beforeEach(async()=>{await db.query('RESET ROLE');await db.query('TRUNCATE public.mcp_oauth_pending, public.mcp_connections');});

describe('MCP protected persistence',()=>{
  it('MCP-02: state is bound to actor/workspace and consumed once',async()=>{
    await pending();
    expect((await take(B)).rowCount).toBe(0);
    expect((await take(A,WB)).rowCount).toBe(0);
    expect((await take()).rows[0].verifier).toBe('v'.repeat(64));
    expect((await take()).rowCount).toBe(0);
  });
  it('MCP-02: expired and unknown states cannot be consumed or persisted',async()=>{
    expect((await take()).rowCount).toBe(0);
    await pending("now() - interval '1 second'");
    expect((await take()).rowCount).toBe(0);
    await expect(finish()).rejects.toThrow('Authorization expired or cancelled');
    expect((await db.query('SELECT * FROM public.mcp_connections')).rowCount).toBe(0);
  });
  it('MCP-04: verified connection persists safely and completion cannot replay',async()=>{
    await pending();await take();await finish();
    const row=(await db.query('SELECT * FROM public.mcp_connections')).rows[0];
    expect(row).toMatchObject({user_id:A,workspace_id:WA,provider:'canva',access_token:'private-token',refresh_token:'private-refresh',tools:[{name:'search-designs'}]});
    expect((await db.query('SELECT * FROM public.mcp_oauth_pending')).rowCount).toBe(0);
    await expect(finish()).rejects.toThrow('Authorization expired or cancelled');
  });
  it.each(['anon','authenticated'])('MCP-04: %s cannot read credentials, pending state or call private RPCs',async(role)=>{
    await pending();await take();await finish();
    const flags=(await db.query(`SELECT relname,relrowsecurity FROM pg_class WHERE relname IN ('mcp_connections','mcp_oauth_pending')`)).rows;
    expect(flags).toHaveLength(2);expect(flags.every(row=>row.relrowsecurity)).toBe(true);
    await db.query(`SET ROLE ${role}`);
    for(const table of ['mcp_connections','mcp_oauth_pending']) await expect(db.query(`SELECT * FROM public.${table}`)).rejects.toMatchObject({code:'42501'});
    await expect(take()).rejects.toMatchObject({code:'42501'});
    await expect(finish()).rejects.toMatchObject({code:'42501'});
    await expect(db.query('SELECT public.mcp_disconnect($1,$2)',[A,WA])).rejects.toMatchObject({code:'42501'});
  });
  it('MCP-05: only one checker acquires a live refresh lease and stale revisions cannot update',async()=>{
    await pending();await take();await finish();
    const revision=(await db.query('SELECT revision FROM public.mcp_connections')).rows[0].revision;
    const claim=()=>db.query(`UPDATE public.mcp_connections SET refresh_lock_until=now()+interval '90 seconds'
      WHERE user_id=$1 AND workspace_id=$2 AND revision=$3 AND refresh_lock_until<now() RETURNING *`,[A,WA,revision]);
    expect((await claim()).rowCount).toBe(1);expect((await claim()).rowCount).toBe(0);
    await db.query('UPDATE public.mcp_connections SET revision=gen_random_uuid()');
    expect((await db.query('UPDATE public.mcp_connections SET access_token=$1 WHERE revision=$2',['stale',revision])).rowCount).toBe(0);
  });
  it('MCP-06: disconnect removes own pending flows and tokens, prevents callback resurrection and preserves other actors',async()=>{
    await pending();await take();
    await db.query(`INSERT INTO public.mcp_connections(user_id,workspace_id,provider,access_token,expires_at,verified_at)
      VALUES ($1,$2,'canva','other-user',now()+interval '1 hour',now()),($3,$4,'canva','other-workspace',now()+interval '1 hour',now())`,[B,WA,A,WB]);
    await db.query('SELECT public.mcp_disconnect($1,$2)',[A,WA]);
    await expect(finish()).rejects.toThrow('Authorization expired or cancelled');
    expect((await db.query('SELECT access_token FROM public.mcp_connections ORDER BY access_token')).rows).toEqual([{access_token:'other-user'},{access_token:'other-workspace'}]);
    expect((await db.query('SELECT * FROM public.mcp_oauth_pending')).rowCount).toBe(0);
  });
});
