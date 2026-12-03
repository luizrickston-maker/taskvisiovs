import { describe,expect,it,vi } from 'vitest';
import { resolveTicket,type TicketDependencies } from './ticket';
function setup(){const deps:TicketDependencies={hash:async text=>'hash:'+text,consume:vi.fn(async()=>({actor_id:'actor',workspace_id:'ws'}))};return deps;}
describe('business-ai function ticket boundary',()=>{
 it('AUTO-06 leaves ordinary user JWT authentication to the existing endpoint',async()=>{
  const deps=setup();expect(await resolveTicket(new Request('https://local'),'create-client-charge',deps)).toBe(null);expect(deps.consume).not.toHaveBeenCalled();
 });
 it('AUTO-06 binds the endpoint and exact body and returns the verified actor',async()=>{
  const deps=setup();const req=new Request('https://local',{method:'POST',headers:{'x-business-ai-ticket':'a'.repeat(64)},body:'{"client_id":"c"}'});
  expect(await resolveTicket(req,'create-client-charge',deps)).toEqual({actor_id:'actor',workspace_id:'ws'});
  expect(deps.consume).toHaveBeenCalledWith('hash:'+'a'.repeat(64),'create-client-charge','hash:{"client_id":"c"}');
  expect(await req.text()).toBe('{"client_id":"c"}');
 });
 it('AUTO-06 rejects malformed and refused tickets instead of falling back to user auth',async()=>{
  const deps=setup();await expect(resolveTicket(new Request('https://local',{headers:{'x-business-ai-ticket':'bad'}}),'create-collaborator',deps)).rejects.toThrow('Invalid delegation ticket');
  deps.consume=async()=>null;await expect(resolveTicket(new Request('https://local',{headers:{'x-business-ai-ticket':'a'.repeat(64)}}),'create-collaborator',deps)).rejects.toThrow('Invalid delegation ticket');
 });
});
