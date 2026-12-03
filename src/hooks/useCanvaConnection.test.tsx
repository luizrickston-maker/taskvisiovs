import { act, renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { CANVA_OAUTH_KEY, useCanvaConnection } from './useCanvaConnection';
const { invoke, rpc } = vi.hoisted(()=>({invoke:vi.fn(),rpc:vi.fn()}));
vi.mock('@/integrations/supabase/client',()=>({supabase:{rpc,functions:{invoke}}}));
vi.mock('@/contexts/AuthContext',()=>({useAuthContextSafe:()=>({user:{id:'user-a'}})}));
const workspace='22222222-2222-4222-8222-222222222201';
const status={configured:true,status:'disconnected',tools:[],verified_at:null,expires_at:null};
const setup=()=>{
  const client=new QueryClient({defaultOptions:{queries:{retry:false},mutations:{retry:false}}});
  const redirect=vi.fn();
  const result=renderHook(()=>useCanvaConnection(redirect),{wrapper:({children}:{children:ReactNode})=><QueryClientProvider client={client}>{children}</QueryClientProvider>});
  return {...result,redirect,client};
};
beforeEach(()=>{sessionStorage.clear();rpc.mockReset().mockResolvedValue({data:workspace,error:null});invoke.mockReset().mockResolvedValue({data:status,error:null});});
describe('useCanvaConnection',()=>{
  it('MCP-07: loads scoped state and redirects only to Canva after storing actor/workspace/state',async()=>{
    const view=setup();await waitFor(()=>expect(view.result.current.data).toEqual(status));
    expect(invoke).toHaveBeenCalledWith('mcp-connections',{body:{action:'status',workspace_id:workspace}});
    const state='a'.repeat(64),url=`https://www.canva.com/api/oauth/authorize?state=${state}`;
    invoke.mockResolvedValueOnce({data:{authorize_url:url,state,workspace_id:workspace},error:null});
    act(()=>view.result.current.act('start'));
    await waitFor(()=>expect(view.redirect).toHaveBeenCalledWith(url));
    expect(JSON.parse(sessionStorage.getItem(CANVA_OAUTH_KEY)!)).toEqual({state,workspaceId:workspace,userId:'user-a'});
  });
  it('MCP-07: verifies and disconnects through server actions, updating cached safe state',async()=>{
    const view=setup();await waitFor(()=>expect(view.result.current.data).toEqual(status));
    const connected={...status,status:'connected',tools:[{name:'search-designs',description:'Search'}]};
    invoke.mockResolvedValueOnce({data:connected,error:null});act(()=>view.result.current.act('check'));
    await waitFor(()=>expect(view.result.current.data).toEqual(connected));
    expect(invoke).toHaveBeenLastCalledWith('mcp-connections',{body:{action:'check',workspace_id:workspace}});
    invoke.mockResolvedValueOnce({data:status,error:null});act(()=>view.result.current.act('disconnect'));
    await waitFor(()=>expect(view.result.current.data).toEqual(status));
    expect(invoke).toHaveBeenLastCalledWith('mcp-connections',{body:{action:'disconnect',workspace_id:workspace}});
  });
  it('MCP-07: surfaces structured server errors and rejects unsafe redirects',async()=>{
    const view=setup();await waitFor(()=>expect(view.result.current.data).toEqual(status));
    invoke.mockResolvedValueOnce({data:null,error:{message:'generic'},response:new Response(JSON.stringify({error:'Configure o aplicativo Canva.'}),{status:503})});
    act(()=>view.result.current.act('start'));await waitFor(()=>expect(view.result.current.actionError?.message).toBe('Configure o aplicativo Canva.'));
    invoke.mockResolvedValueOnce({data:{authorize_url:'https://attacker.test',state:'a'.repeat(64),workspace_id:workspace},error:null});
    act(()=>view.result.current.act('start'));await waitFor(()=>expect(view.result.current.actionError?.message).toContain('autorização Canva retornou'));
    expect(view.redirect).not.toHaveBeenCalled();expect(sessionStorage.getItem(CANVA_OAUTH_KEY)).toBeNull();
  });
});
