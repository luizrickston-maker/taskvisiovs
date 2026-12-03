import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { resolveTicket } from './ticket.ts';

async function hash(text:string) {
 return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(text))),b=>b.toString(16).padStart(2,'0')).join('');
}
export async function delegatedIdentity(req:Request,functionName:string,bodyText?:string):Promise<{actor_id:string;workspace_id:string}|null> {
 return resolveTicket(req,functionName,{hash,consume:async(tokenHash,name,bodyHash)=>{
   const admin=createClient(Deno.env.get('SUPABASE_URL')!,Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
   const {data,error}=await admin.rpc('business_ai_consume_ticket',{p_hash:tokenHash,p_function:name,p_body_hash:bodyHash});
   if(error) throw new Error('Invalid delegation ticket');
   return data;
 }},bodyText);
}
export async function functionUser<T extends {data:{user:unknown};error:unknown}>(req:Request,name:string,legacy:()=>Promise<T>):Promise<T> {
 const delegated=await delegatedIdentity(req,name);
 if(!delegated) return legacy();
 const admin=createClient(Deno.env.get('SUPABASE_URL')!,Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
 return await admin.auth.admin.getUserById(delegated.actor_id) as T;
}
