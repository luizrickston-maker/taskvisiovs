import { stripActionTokens } from './ai-action-dispatcher';

export interface BusinessChatRequest {
 url:string; publicKey:string; token:string; input:string; requestId:string; agentId?:string; signal?:AbortSignal;
}
export async function askBusinessAI(request:BusinessChatRequest,fetcher:typeof fetch=fetch):Promise<string> {
 let response:Response;
 try {
   response=await fetcher(`${request.url}/functions/v1/business-ai`,{
     method:'POST',headers:{'Content-Type':'application/json',Authorization:`Bearer ${request.token}`,apikey:request.publicKey},
     body:JSON.stringify({action:'chat',input:request.input,request_id:request.requestId,agent_id:request.agentId}),signal:request.signal,
   });
 } catch {
   throw new Error('Conexao interrompida. A operacao pode continuar no servidor; consulte o historico em Agentes de IA antes de repetir.');
 }
 const payload=await response.json().catch(()=>null);
 if(!response.ok || payload?.error) throw new Error(payload?.error || payload?.text || 'Falha ao executar pedido empresarial.');
 if(typeof payload?.text!=='string') throw new Error('Resposta empresarial invalida.');
 // The server already executed its tools; never replay textual legacy commands.
 return stripActionTokens(payload.text);
}
