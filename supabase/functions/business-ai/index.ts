import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { createBusinessHandler, telegramChunks, type Actor, type BusinessHTTPDeps } from '../_shared/business-ai/http.ts';
import { runAgent, type Turn } from '../_shared/business-ai/agent.ts';
import { completeProvider, type ProviderConfig } from '../_shared/business-ai/provider.ts';
import { integrationBody, redactIntegrationResult } from '../_shared/business-ai/integrations.ts';

const url = Deno.env.get('SUPABASE_URL')!;
const service = createClient(url,Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,{auth:{persistSession:false,autoRefreshToken:false}});
function userClient(req:Request) {
 return createClient(url,Deno.env.get('SUPABASE_ANON_KEY')!,{global:{headers:{Authorization:req.headers.get('Authorization') || ''}},auth:{persistSession:false,autoRefreshToken:false}});
}
function checked<T>(result:{data:T;error:{message:string}|null}):T {
 if(result.error) throw new Error(result.error.message);
 return result.data;
}
async function sha256(text:string) {
 return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(text))),b=>b.toString(16).padStart(2,'0')).join('');
}
async function configuration(actor:Actor,agentId?:string):Promise<ProviderConfig> {
 let query=service.from('ai_agents').select('*').eq('user_id',actor.userId).eq('is_active',true);
 if(agentId) query=query.eq('id',agentId); else query=query.eq('is_default',true);
 const agent=checked(await query.maybeSingle());
 if(agentId && !agent) throw new Error('Agente nao encontrado ou inativo.');
 let key=null;
 if(agent?.api_key_id) key=checked(await service.from('ai_api_keys').select('provider,api_key').eq('id',agent.api_key_id).eq('user_id',actor.userId).eq('is_active',true).maybeSingle());
 if(!key) key=checked(await service.from('ai_api_keys').select('provider,api_key').eq('user_id',actor.userId).eq('is_active',true).order('created_at',{ascending:false}).limit(1).maybeSingle());
 if(!key?.api_key) throw new Error('Cadastre uma chave de IA na sua conta em Agentes de IA.');
 const defaults:Record<string,string>={openai:'gpt-4o-mini',google:'gemini-2.5-flash',gemini:'gemini-2.5-flash',anthropic:'claude-sonnet-4-5',openrouter:'openai/gpt-4o-mini'};
 return {provider:key.provider,key:key.api_key,model:agent?.model_name || defaults[key.provider] || '',prompt:agent?.system_prompt};
}
const deps:BusinessHTTPDeps={
 webhookSecret:Deno.env.get('TELEGRAM_WEBHOOK_SECRET'),
 authenticate:async(req,workspaceId)=>{
   if(!req.headers.get('Authorization')?.startsWith('Bearer ')) return null;
   const sb=userClient(req);
   const {data,error}=await sb.auth.getUser();
   if(error || !data.user) return null;
   let workspace=workspaceId;
   if(!workspace) workspace=checked(await sb.rpc('get_my_workspace_id'));
   return workspace?{userId:data.user.id,workspaceId:workspace}:null;
 },
 isAdmin:async actor=>{
   const {data,error}=await service.auth.admin.getUserById(actor.userId);
   const bannedUntil=(data.user as {banned_until?:string}|null)?.banned_until;
   if(error || !data.user || (bannedUntil && new Date(bannedUntil)>new Date())) return false;
   return checked(await service.rpc('is_workspace_admin',{_workspace_id:actor.workspaceId,_user_id:actor.userId}))===true;
 },
 pair:async(req,actor)=>{
   if(!Deno.env.get('TELEGRAM_BOT_TOKEN') || !Deno.env.get('TELEGRAM_WEBHOOK_SECRET')) throw new Error('Telegram ainda nao configurado no servidor.');
   const code=crypto.randomUUID().replaceAll('-','');
   const expires_at=checked(await userClient(req).rpc('business_ai_pair',{p_workspace_id:actor.workspaceId,p_code_hash:await sha256(code)}));
   return {code,expires_at,bot_username:Deno.env.get('TELEGRAM_BOT_USERNAME') || null};
 },
 status:async actor=>{
   const link=checked(await service.from('business_ai_channel_links').select('id,channel,created_at').eq('actor_id',actor.userId).eq('workspace_id',actor.workspaceId).maybeSingle());
   const runs=checked(await service.from('business_ai_runs').select('id,channel,status,input,response,created_at,finished_at').eq('actor_id',actor.userId).eq('workspace_id',actor.workspaceId).order('created_at',{ascending:false}).limit(10));
   const actions=runs.length?checked(await service.from('business_ai_actions').select('run_id,call_id,command,result,created_at').in('run_id',runs.map(r=>r.id)).order('created_at',{ascending:false}).limit(100)):[];
   return {configured:!!(Deno.env.get('TELEGRAM_BOT_TOKEN') && Deno.env.get('TELEGRAM_WEBHOOK_SECRET')),bot_username:Deno.env.get('TELEGRAM_BOT_USERNAME') || null,link,runs,actions};
 },
 revoke:async(req,actor)=>{checked(await userClient(req).rpc('business_ai_revoke',{p_workspace_id:actor.workspaceId}));},
 consumePair:async(code,sender,chat)=>checked(await service.rpc('business_ai_consume_pair',{p_hash:await sha256(code),p_sender:sender,p_chat:chat})),
 resolveSender:async(sender,chat)=>{
   const row=checked(await service.from('business_ai_channel_links').select('actor_id,workspace_id').eq('channel','telegram').eq('sender_id',sender).eq('chat_id',chat).maybeSingle());
   return row?{userId:row.actor_id,workspaceId:row.workspace_id}:null;
 },
 claim:async(actor,key,input,channel)=>{
   const find=()=>service.from('business_ai_runs').select('id,status,input,response,telegram_delivered_at').eq('actor_id',actor.userId).eq('workspace_id',actor.workspaceId).eq('request_key',key).maybeSingle();
   const existing=checked(await find());
   if(existing) {
     if(existing.input!==input) throw new Error('Identificador de requisicao reutilizado com outro comando.');
     return {id:existing.id,kind:existing.status==='running'?'busy':'cached',text:existing.response,delivered:!!existing.telegram_delivered_at};
   }
   const inserted=await service.from('business_ai_runs').insert({workspace_id:actor.workspaceId,actor_id:actor.userId,request_key:key,channel,input}).select('id').single();
   if(inserted.error?.code==='23505') {
     const raced=checked(await find());
     if(raced && raced.input!==input) throw new Error('Identificador de requisicao conflitante.');
     return {id:raced?.id || '',kind:'busy'};
   }
   return {id:checked(inserted).id,kind:'new'};
 },
 run:async(actor,runId,input,agentId)=>{
   const config=await configuration(actor,agentId);
   const previous=checked(await service.from('business_ai_runs').select('input,response').eq('actor_id',actor.userId).eq('workspace_id',actor.workspaceId).eq('status','completed').order('created_at',{ascending:false}).limit(6));
   const history:Turn[]=previous.reverse().flatMap(r=>[{role:'user' as const,content:r.input.slice(0,6000)},{role:'assistant' as const,content:(r.response || '').slice(0,6000)}]);
   return runAgent(input,history,{
     complete:turns=>completeProvider(config,turns),
     execute:async call=>{
       if(call.arguments.operation!=='integration') return checked(await service.rpc('business_ai_delegate',{p_actor_id:actor.userId,p_run_id:runId,p_call_id:call.id,p_command:call.arguments}));
       const name=String(call.arguments.function_name || '');
       const body=JSON.stringify(integrationBody(name,call.arguments.data,actor.workspaceId,crypto.randomUUID()+crypto.randomUUID()));
       const ticket=crypto.randomUUID().replaceAll('-','')+crypto.randomUUID().replaceAll('-','');
       const reservation=checked(await service.rpc('business_ai_prepare_integration',{p_run_id:runId,p_call_id:call.id,p_command:call.arguments,p_token_hash:await sha256(ticket),p_body_hash:await sha256(body)}));
       if(!reservation.execute) return reservation.result;
       const response=await fetch(`${url}/functions/v1/${name}`,{method:'POST',headers:{'Content-Type':'application/json',Authorization:`Bearer ${Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')}`,'x-business-ai-ticket':ticket},body,signal:AbortSignal.timeout(45000)});
       const payload=await response.json();
       const result={ok:response.ok && !payload?.error,...(response.ok && !payload?.error?{data:redactIntegrationResult(payload)}:{error:String(payload?.error || `Integracao falhou (HTTP ${response.status})`)})};
       checked(await service.from('business_ai_actions').update({result}).eq('run_id',runId).eq('call_id',call.id));
       return result;
     },
   });
 },
 finish:async(id,text,failed)=>{checked(await service.from('business_ai_runs').update({status:failed?'failed':'completed',response:text,finished_at:new Date().toISOString()}).eq('id',id).eq('status','running'));},
 send:async(chat,text)=>{
   const token=Deno.env.get('TELEGRAM_BOT_TOKEN');
   if(!token) throw new Error('Telegram nao configurado.');
   for(const chunk of telegramChunks(text)) {
     const response=await fetch(`https://api.telegram.org/bot${token}/sendMessage`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({chat_id:chat,text:chunk}),signal:AbortSignal.timeout(15000)});
     const payload=await response.json().catch(()=>null);
     if(!response.ok || payload?.ok!==true) throw new Error('Falha na entrega da resposta Telegram.');
   }
 },
 delivered:async id=>{checked(await service.from('business_ai_runs').update({telegram_delivered_at:new Date().toISOString()}).eq('id',id));},
};
Deno.serve(createBusinessHandler(deps));
