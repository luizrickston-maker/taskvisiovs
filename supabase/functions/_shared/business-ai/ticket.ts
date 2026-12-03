export interface DelegatedIdentity {actor_id:string;workspace_id:string}
export interface TicketDependencies {
 hash(text:string):Promise<string>;
 consume(hash:string,functionName:string,bodyHash:string):Promise<DelegatedIdentity|null>;
}
export async function resolveTicket(req:Request,functionName:string,deps:TicketDependencies,bodyText?:string):Promise<DelegatedIdentity|null> {
 const ticket=req.headers.get('x-business-ai-ticket');
 if(ticket===null) return null;
 if(!/^[a-f0-9]{64}$/.test(ticket)) throw new Error('Invalid delegation ticket');
 const body=bodyText ?? await req.clone().text();
 const identity=await deps.consume(await deps.hash(ticket),functionName,await deps.hash(body));
 if(!identity?.actor_id || !identity.workspace_id) throw new Error('Invalid delegation ticket');
 return identity;
}
