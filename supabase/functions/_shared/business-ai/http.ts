import { runFailed, type AgentResult } from './agent.ts';

export type Actor = { userId:string; workspaceId:string };
export type Claim = { id:string; kind:'new'|'cached'|'busy'; text?:string; delivered?:boolean };
export interface BusinessHTTPDeps {
  webhookSecret?:string;
  authenticate(req:Request, workspaceId?:string):Promise<Actor|null>;
  isAdmin(actor:Actor):Promise<boolean>;
  pair(req:Request,actor:Actor):Promise<unknown>;
  status(actor:Actor):Promise<unknown>;
  revoke(req:Request,actor:Actor):Promise<void>;
  consumePair(code:string,sender:string,chat:string):Promise<unknown>;
  resolveSender(sender:string,chat:string):Promise<Actor|null>;
  claim(actor:Actor,key:string,input:string,channel:'app'|'telegram'):Promise<Claim>;
  run(actor:Actor,runId:string,input:string,agentId?:string):Promise<AgentResult>;
  finish(id:string,text:string,failed:boolean):Promise<void>;
  send(chat:string,text:string):Promise<void>;
  delivered(id:string):Promise<void>;
}
const headers = { 'Content-Type':'application/json','Access-Control-Allow-Origin':'*','Access-Control-Allow-Headers':'authorization,apikey,content-type,x-client-info,x-telegram-bot-api-secret-token' };
const json = (value:unknown,status=200) => new Response(JSON.stringify(value),{status,headers});
const errorText = (error:unknown) => error instanceof Error ? error.message : 'Falha ao executar operacao.';
const keyPattern = /^[a-zA-Z0-9_-]{8,100}$/;
interface IncomingBody {
 action?:string; workspace_id?:string; input?:string; request_id?:string; agent_id?:string; update_id?:number;
 message?:{text?:string;chat?:{type?:string;id?:number};from?:{id?:number;is_bot?:boolean}};
}

async function execute(deps:BusinessHTTPDeps,actor:Actor,key:string,input:string,channel:'app'|'telegram',agentId?:string) {
  const claim=await deps.claim(actor,key,input,channel);
  if (claim.kind!=='new') return {...claim,text:claim.text || 'Ja existe uma execucao em andamento. Consulte o historico antes de repetir.'};
  try {
    const result=await deps.run(actor,claim.id,input,agentId);
    // REL-06/REL-07: failed only when nothing succeeded after the last failure.
    await deps.finish(claim.id,result.text,runFailed(result.actions,result.limited));
    return {...claim,text:result.text};
  } catch(error) {
    const text=`Execucao interrompida: ${errorText(error)} Operacoes anteriores podem ter sido aplicadas. Consulte o historico (execucao ${claim.id}) antes de repetir.`;
    await deps.finish(claim.id,text,true);
    return {...claim,text};
  }
}

export function createBusinessHandler(deps:BusinessHTTPDeps) {
 return async(req:Request):Promise<Response> => {
  if(req.method==='OPTIONS') return new Response(null,{headers});
  if(req.method!=='POST') return json({error:'Method not allowed'},405);
  const telegram=new URL(req.url).pathname.endsWith('/telegram');
  if(telegram && (!deps.webhookSecret || req.headers.get('x-telegram-bot-api-secret-token')!==deps.webhookSecret)) return json({error:'Unauthorized'},401);
  let body:IncomingBody;
  try { const raw=await req.text(); if(raw.length>64000) return json({error:'Payload too large'},413);body=JSON.parse(raw);if(!body || typeof body!=='object' || Array.isArray(body)) throw new Error(); }
  catch { return json({error:'Invalid JSON'},400); }
  try {
   if(telegram) {
    const message=body.message;
    if(!Number.isSafeInteger(body.update_id) || !message || message.chat?.type!=='private' || message.from?.is_bot
      || !message.from || !Number.isSafeInteger(message.from.id) || !Number.isSafeInteger(message.chat?.id)
      || message.from.id!==message.chat.id || typeof message.text!=='string') return json({ok:true,ignored:true});
    const sender=String(message.from.id),chat=String(message.chat.id),input=message.text.trim();
    const pairing=input.match(/^\/(?:start|vincular)(?:@\w+)?\s+([a-f0-9]{32})$/i);
    if(pairing) {
      try { await deps.consumePair(pairing[1].toLowerCase(),sender,chat);await deps.send(chat,'Telegram conectado ao seu workspace TaskVisio.'); }
      catch { await deps.send(chat,'Codigo invalido ou expirado. Gere um novo codigo no app.'); }
      return json({ok:true});
    }
    if(!input || input.length>20000) {await deps.send(chat,'Envie um comando de texto de ate 20.000 caracteres.');return json({ok:true});}
    const actor=await deps.resolveSender(sender,chat);
    if(!actor || !await deps.isAdmin(actor)) {await deps.send(chat,'Telegram nao vinculado ou acesso revogado. Vincule sua conta em Agentes de IA no app.');return json({ok:true});}
    const result=await execute(deps,actor,`telegram:${body.update_id}`,input,'telegram');
    if(result.kind==='busy') return json({error:'Execution in progress'},503);
    if(!result.delivered) {await deps.send(chat,result.text);await deps.delivered(result.id);}
    return json({ok:true,run_id:result.id});
   }
   const actor=await deps.authenticate(req,body.workspace_id);
   if(!actor) return json({error:'Unauthorized or forbidden workspace'},401);
   if(!await deps.isAdmin(actor)) return json({error:'Workspace manager required'},403);
   if(body.action==='pair') return json(await deps.pair(req,actor));
   if(body.action==='status') return json(await deps.status(actor));
   if(body.action==='revoke') {await deps.revoke(req,actor);return json({ok:true});}
   if(body.action!=='chat') return json({error:'Unknown action'},400);
   if(typeof body.input!=='string' || !body.input.trim() || body.input.length>20000 || typeof body.request_id!=='string' || !keyPattern.test(body.request_id)) return json({error:'Invalid input or request_id'},400);
   const result=await execute(deps,actor,`app:${body.request_id}`,body.input,'app',body.agent_id);
   return json({text:result.text,run_id:result.id},result.kind==='busy'?409:200);
  } catch { return json({error:'Falha no servico empresarial. Consulte o historico antes de repetir.'},500); }
 };
}

export function telegramChunks(text:string):string[] {
 const chunks:string[]=[];
 // Chunk by code points to avoid splitting a surrogate pair at the boundary.
 const characters=Array.from(text);
 for(let offset=0;offset<characters.length;offset+=3500) chunks.push(characters.slice(offset,offset+3500).join(''));
 return chunks.length?chunks:['Sem resposta.'];
}
