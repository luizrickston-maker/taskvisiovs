import { describe,expect,it } from 'vitest';
import { integrationBody,redactIntegrationResult } from './integrations';
describe('business-ai integrations',()=>{
 it('binds collaborator and client operations to the resolved workspace',()=>{
  expect(integrationBody('create-collaborator',{email:'a@example.com',workspace_id:'foreign',password:'from-model'},'bound','generated')).toEqual({email:'a@example.com',workspace_id:'bound',password:'generated'});
  expect(integrationBody('invite-client-user',{clientId:'c',workspaceId:'foreign'},'bound','')).toEqual({clientId:'c',workspaceId:'bound'});
 });
 it('rejects arbitrary endpoints',()=>{expect(()=>integrationBody('admin-delete-user',{},'ws','')).toThrow('nao permitida');});
 it('redacts nested credentials but preserves task links and outcomes',()=>{
  expect(redactIntegrationResult({ok:true,password:'secret',magicLink:'https://task/briefing',user:{email:'a@example.com',refresh_token:'secret'}})).toEqual({ok:true,magicLink:'https://task/briefing',user:{email:'a@example.com'}});
 });
});
