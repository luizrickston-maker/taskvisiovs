export const INTEGRATIONS:Record<string,string>={
 'create-client-charge':'Checkout InfinitePay: client_id, descricao, valor, due_date, recorrente?, frequencia?.',
 'send-charge-now':'Enviar cobranca por WhatsApp: charge_id.',
 'create-collaborator':'Criar login de colaborador: email, name, role, cost?, contract_type?, payment_day?. A senha inicial e gerada no servidor.',
 'invite-client-user':'Convidar usuario cliente: email, clientId, clientName?, regeneratePassword?.',
 'generate-client-portal-link':'Gerar acesso do cliente: clientId, email.',
 'generate-briefing-magic-link':'Gerar link de preenchimento: briefing_id.',
 'generate-video-briefing-magic-link':'Gerar link do briefing de video: video_editing_briefing_id.',
 'frameio-create-structure':'Frame.io: mode=list_projects para consultar. Para executar: flow=client_structure ou video_project, clientId, projectName?, frameioProjectId?, dateISO?, tipo?, nomeProjeto?.',
};
export function integrationBody(name:string,data:unknown,workspaceId:string,generatedPassword:string):Record<string,unknown> {
 if(!Object.hasOwn(INTEGRATIONS,name)) throw new Error('Integracao nao permitida.');
 if(!data || typeof data!=='object' || Array.isArray(data)) throw new Error('Dados de integracao invalidos.');
 const body={...data as Record<string,unknown>};
 delete body.actor_id;delete body.user_id;
 if(name==='create-collaborator') {body.workspace_id=workspaceId;body.password=generatedPassword;}
 if(name==='invite-client-user' || name==='generate-client-portal-link') body.workspaceId=workspaceId;
 return body;
}
export function redactIntegrationResult(value:unknown):unknown {
 if(Array.isArray(value)) return value.map(redactIntegrationResult);
 if(value && typeof value==='object') return Object.fromEntries(Object.entries(value).filter(([key])=>!/(password|senha|secret|access_token|refresh_token|api_key)/i.test(key)).map(([key,item])=>[key,redactIntegrationResult(item)]));
 return value;
}
