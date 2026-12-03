import { render,screen,fireEvent,waitFor } from '@testing-library/react';
import { QueryClient,QueryClientProvider } from '@tanstack/react-query';
import { beforeEach,describe,expect,it,vi } from 'vitest';
import { BusinessAIChannels } from './BusinessAIChannels';
const invoke=vi.hoisted(()=>vi.fn());
vi.mock('@/integrations/supabase/client',()=>({supabase:{functions:{invoke}}}));
vi.mock('@/hooks/useWorkspaceAdmin',()=>({useWorkspaceAdmin:()=>({data:true,isLoading:false})}));
vi.mock('@/contexts/AuthContext',()=>({useAuthContext:()=>({user:{id:'manager'}})}));
const base={configured:true,bot_username:'taskvisio_bot',link:null,runs:[],actions:[]};
function mount(){return render(<QueryClientProvider client={new QueryClient({defaultOptions:{queries:{retry:false}}})}><BusinessAIChannels/></QueryClientProvider>);}
beforeEach(()=>{invoke.mockReset();invoke.mockResolvedValue({data:base,error:null});});
describe('BusinessAIChannels',()=>{
 it('UI-02 renders pairing and a Telegram deep link',async()=>{
   mount();await screen.findByText('Desconectado');
   invoke.mockImplementation(async(_name,{body})=>({data:body.action==='pair'?{code:'a'.repeat(32),expires_at:'2026-12-02T23:59:00Z',bot_username:'taskvisio_bot'}:base,error:null}));
   fireEvent.click(screen.getByRole('button',{name:'Gerar vinculo'}));
   const link=await screen.findByRole('link',{name:'Abrir Telegram'});expect(link).toHaveAttribute('href','https://t.me/taskvisio_bot?start='+'a'.repeat(32));expect(screen.getByText('/start '+'a'.repeat(32))).toBeVisible();
 });
 it('UI-02 revokes a connected channel and refreshes state',async()=>{
   invoke.mockResolvedValueOnce({data:{...base,link:{id:'link'}},error:null});mount();
   fireEvent.click(await screen.findByRole('button',{name:'Desconectar'}));
   await waitFor(()=>expect(invoke).toHaveBeenCalledWith('business-ai',{body:{action:'revoke'}}));await screen.findByText('Desconectado');
 });
 it('UI-02 displays service errors',async()=>{
   invoke.mockResolvedValue({data:{error:'Servico indisponivel'},error:null});mount();expect(await screen.findByRole('alert')).toHaveTextContent('Servico indisponivel');
 });
 it('UI-02 shows recorded business failure results',async()=>{
   invoke.mockResolvedValue({data:{...base,runs:[{id:'run',channel:'telegram',status:'failed',input:'Criar Film',response:'Campo ausente',created_at:'2026-12-02'}],actions:[{run_id:'run',call_id:'c',command:{operation:'create'},result:{ok:false,error:'Campo ausente'}}]},error:null});
   mount();const summary=await screen.findByText(/Criar Film/);fireEvent.click(summary);expect(screen.getByText('Campo ausente')).toBeInTheDocument();expect(screen.getByText(/"ok": false/)).toBeInTheDocument();
 });
});
