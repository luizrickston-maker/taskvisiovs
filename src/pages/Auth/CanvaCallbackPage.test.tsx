import { StrictMode } from 'react';
import { render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import CanvaCallbackPage from './CanvaCallbackPage';
const { invoke, auth }=vi.hoisted(()=>({invoke:vi.fn(),auth:{user:{id:'user-a'} as {id:string}|null,loading:false}}));
vi.mock('@/contexts/AuthContext',()=>({useAuthContext:()=>auth}));
vi.mock('@/hooks/useCanvaConnection',()=>({CANVA_OAUTH_KEY:'taskvision_canva_oauth',invokeCanva:invoke}));
const state='a'.repeat(64),workspace='22222222-2222-4222-8222-222222222201';
const setup=(query=`?code=code&state=${state}`)=>render(<StrictMode><MemoryRouter initialEntries={['/auth/canva/callback'+query]}><QueryClientProvider client={new QueryClient()}><Routes><Route path="/auth/canva/callback" element={<CanvaCallbackPage/>}/><Route path="/pj/automacoes" element={<p>Central de automações</p>}/></Routes></QueryClientProvider></MemoryRouter></StrictMode>);
beforeEach(()=>{sessionStorage.clear();auth.loading=false;auth.user={id:'user-a'};invoke.mockReset().mockResolvedValue({status:'connected',configured:true,tools:[]});});
const store=(userId='user-a')=>sessionStorage.setItem('taskvision_canva_oauth',JSON.stringify({state,workspaceId:workspace,userId}));
describe('Canva callback lifecycle',()=>{
  it('MCP-07: StrictMode completes exactly once with original workspace and returns to hub',async()=>{
    store();setup();expect(await screen.findByText('Central de automações')).toBeInTheDocument();
    expect(invoke).toHaveBeenCalledTimes(1);
    expect(invoke).toHaveBeenCalledWith({action:'complete',code:'code',state,workspace_id:workspace});
    expect(sessionStorage.getItem('taskvision_canva_oauth')).toBeNull();
  });
  it.each(['missing','wrong-user','wrong-state'])('MCP-07: refuses %s browser state without server calls',async(kind)=>{
    if(kind!=='missing')store(kind==='wrong-user'?'other-user':'user-a');
    setup(kind==='wrong-state'?'?code=code&state=wrong':undefined);
    expect(await screen.findByRole('alert')).toHaveTextContent('Autorização inválida');expect(invoke).not.toHaveBeenCalled();
  });
  it('MCP-07: cancellation and missing code are readable and never exchanged',async()=>{
    store();setup(`?error=access_denied&state=${state}`);
    expect(await screen.findByRole('alert')).toHaveTextContent('autorização do Canva foi cancelada');expect(invoke).not.toHaveBeenCalled();
  });
  it('MCP-07: missing authorization code is refused before invoking the server',async()=>{
    store();setup(`?state=${state}`);
    expect(await screen.findByRole('alert')).toHaveTextContent('Código de autorização ausente');expect(invoke).not.toHaveBeenCalled();
  });
  it('MCP-07: server failure stays on callback with retry navigation',async()=>{
    store();invoke.mockRejectedValueOnce(new Error('A autorização expirou.'));setup();
    expect(await screen.findByRole('alert')).toHaveTextContent('A autorização expirou.');
    expect(screen.getByRole('link',{name:'Voltar para Automações'})).toHaveAttribute('href','/pj/automacoes');
    expect(screen.queryByText('Central de automações')).not.toBeInTheDocument();
  });
  it('MCP-07: signed-out users cannot consume state or exchange a token',async()=>{
    store();auth.user=null;setup();await waitFor(()=>expect(screen.getByRole('link',{name:'Entrar na conta'})).toBeInTheDocument());
    expect(invoke).not.toHaveBeenCalled();expect(sessionStorage.getItem('taskvision_canva_oauth')).not.toBeNull();
  });
});
