import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { CanvaConnectionCard } from './CanvaConnectionCard';
import type { CanvaConnection } from '@/hooks/useCanvaConnection';
const { state, act, retry }=vi.hoisted(()=>({state:{data:{configured:true,status:'disconnected',tools:[],verified_at:null,expires_at:null} as CanvaConnection,isLoading:false,error:null as Error|null,actionPending:false,actionError:null as Error|null},act:vi.fn(),retry:vi.fn()}));
vi.mock('@/hooks/useCanvaConnection',()=>({useCanvaConnection:()=>({...state,act,retry})}));
beforeEach(()=>{state.data={configured:true,status:'disconnected',tools:[],verified_at:null,expires_at:null};state.isLoading=false;state.error=null;state.actionPending=false;state.actionError=null;act.mockReset();retry.mockReset();});
describe('Canva connection card',()=>{
  it('MCP-07: disconnected starts authorization, pending disables duplicate clicks',()=>{
    const view=render(<CanvaConnectionCard/>);fireEvent.click(screen.getByRole('button',{name:'Conectar Canva'}));expect(act).toHaveBeenCalledWith('start');
    state.actionPending=true;view.rerender(<CanvaConnectionCard/>);expect(screen.getByRole('button',{name:'Aguarde...'})).toBeDisabled();
  });
  it('MCP-03/05/06: connected exposes discovered tools and real check/disconnect actions',()=>{
    state.data={...state.data,status:'connected',tools:[{name:'search-designs',description:'Search'}]};render(<CanvaConnectionCard/>);
    expect(screen.getByText('Conectado')).toBeInTheDocument();expect(screen.getByText('1 ferramentas descobertas')).toBeInTheDocument();
    fireEvent.click(screen.getByText('Ferramentas disponíveis'));expect(screen.getByText('search-designs')).toBeVisible();
    fireEvent.click(screen.getByRole('button',{name:'Verificar conexão'}));expect(act).toHaveBeenCalledWith('check');
    fireEvent.click(screen.getByRole('button',{name:'Desconectar Canva'}));expect(act).toHaveBeenLastCalledWith('disconnect');
  });
  it('MCP-07: missing configuration and errors never appear connected',()=>{
    state.data.configured=false;const view=render(<CanvaConnectionCard/>);
    expect(screen.getByText('Configuração pendente')).toBeInTheDocument();expect(screen.queryByRole('button',{name:'Conectar Canva'})).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button',{name:'Configurar Canva'}));expect(screen.getByRole('dialog',{name:'Conectar Canva via MCP'})).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button',{name:'Entendi'}));
    state.error=new Error('Unavailable');view.rerender(<CanvaConnectionCard/>);
    expect(screen.getByRole('alert')).toHaveTextContent('Não foi possível verificar');expect(screen.queryByText('Conectado')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button',{name:'Tentar novamente'}));expect(retry).toHaveBeenCalledOnce();
  });
  it('MCP-05/07: expired state offers reconnect and displays action failures',()=>{
    state.data.status='requires_reconnect';state.actionError=new Error('Reconecte a conta.');render(<CanvaConnectionCard/>);
    fireEvent.click(screen.getByRole('button',{name:'Reconectar Canva'}));expect(act).toHaveBeenCalledWith('start');
    expect(screen.getByRole('alert')).toHaveTextContent('Reconecte a conta.');expect(screen.queryByText('Conectado')).not.toBeInTheDocument();
  });
  it('MCP-07: missing app credentials override any cached connected flag',()=>{
    state.data={...state.data,configured:false,status:'connected'};render(<CanvaConnectionCard/>);
    expect(screen.getByText('Configuração pendente')).toBeInTheDocument();expect(screen.queryByText('Conectado')).not.toBeInTheDocument();
    expect(screen.queryByRole('button',{name:'Verificar conexão'})).not.toBeInTheDocument();
  });
});
