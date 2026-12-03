import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link2, Unplug, RefreshCw, Loader2, Send, Copy } from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import { useWorkspaceAdmin } from '@/hooks/useWorkspaceAdmin';
import { useAuthContext } from '@/contexts/AuthContext';
import { Button } from '@/components/ui/button';

interface ModelTrace { model:string;provider:string;tier:string;reason:string;status:string;call:number;input_tokens:number|null;output_tokens:number|null }
interface Run { id:string; channel:string; status:string; input:string; response:string|null; created_at:string;model_trace?:ModelTrace[] }
interface Action { run_id:string; call_id:string; command:Record<string,unknown>; result:Record<string,unknown> }
interface Status { configured:boolean; bot_username:string|null; link:{id:string;created_at:string}|null; runs:Run[]; actions:Action[] }
interface Pair { code:string; expires_at:string; bot_username:string|null }

async function call<T>(action:string):Promise<T> {
 const {data,error}=await supabase.functions.invoke('business-ai',{body:{action}});
 if(error || data?.error) throw new Error(data?.error || error?.message || 'Falha no servico empresarial.');
 return data as T;
}

export function BusinessAIChannels() {
 const admin=useWorkspaceAdmin();
 const {user}=useAuthContext();
 const cache=useQueryClient();
 const [pair,setPair]=useState<Pair|null>(null);
 const [clipboardError,setClipboardError]=useState('');
 const status=useQuery({queryKey:['business-ai-channel-status',user?.id],queryFn:()=>call<Status>('status'),enabled:admin.data===true && !!user,refetchInterval:15000});
 const create=useMutation({mutationFn:()=>call<Pair>('pair'),onSuccess:result=>{setPair(result);setClipboardError('');}});
 const revoke=useMutation({mutationFn:()=>call('revoke'),onSuccess:()=>{setPair(null);cache.invalidateQueries({queryKey:['business-ai-channel-status']});}});
 if(admin.isLoading || admin.data!==true) return null;
 const data=status.data;
 const username=pair?.bot_username || data?.bot_username;
 const validUsername=typeof username==='string' && /^[a-zA-Z0-9_]{5,32}$/.test(username);
 const error=status.error || create.error || revoke.error;
 return <section aria-label="Telegram e execucoes" className="space-y-4 border-y py-5">
   <div className="flex flex-wrap items-center justify-between gap-3">
     <div><h2 className="text-lg font-semibold">Telegram</h2><p className="text-sm text-muted-foreground">{status.isLoading?'Carregando...':data?.link?'Conectado':data?.configured?'Desconectado':'Indisponivel no servidor'}</p></div>
     <div className="flex flex-wrap items-center gap-2">
       <Button variant="ghost" size="icon" title="Atualizar conexao" aria-label="Atualizar conexao" disabled={status.isFetching} onClick={()=>status.refetch()}><RefreshCw className={`h-4 w-4 ${status.isFetching?'animate-spin':''}`}/></Button>
       {data?.link?<Button variant="outline" onClick={()=>revoke.mutate()} disabled={revoke.isPending}><Unplug className="mr-2 h-4 w-4"/>Desconectar</Button>:<Button onClick={()=>create.mutate()} disabled={!data?.configured || create.isPending}>{create.isPending?<Loader2 className="mr-2 h-4 w-4 animate-spin"/>:<Link2 className="mr-2 h-4 w-4"/>}Gerar vinculo</Button>}
     </div>
   </div>
   {error && <p role="alert" className="text-sm text-destructive">{error.message}</p>}
   {pair && !data?.link && <div className="space-y-2">
     <div className="flex flex-wrap items-center gap-2"><span className="text-sm font-medium">Codigo de vinculo</span><code className="max-w-full break-all text-sm">/start {pair.code}</code><Button variant="ghost" size="icon" title="Copiar codigo" aria-label="Copiar codigo" onClick={()=>navigator.clipboard.writeText(`/start ${pair.code}`).catch(()=>setClipboardError('Nao foi possivel copiar.'))}><Copy className="h-4 w-4"/></Button></div>
     <p className="text-xs text-muted-foreground">Valido ate {new Date(pair.expires_at).toLocaleTimeString('pt-BR')}</p>
     {validUsername && <Button asChild variant="outline"><a href={`https://t.me/${username}?start=${pair.code}`} target="_blank" rel="noopener noreferrer"><Send className="mr-2 h-4 w-4"/>Abrir Telegram</a></Button>}
     {clipboardError && <p role="alert" className="text-sm text-destructive">{clipboardError}</p>}
   </div>}
   <div className="space-y-2"><h3 className="text-sm font-medium">Execucoes recentes</h3>
     {!data?.runs?.length && <p className="text-sm text-muted-foreground">Nenhuma execucao.</p>}
     {data?.runs.map(run=><details key={run.id} className="border-b py-2">
       <summary className="cursor-pointer break-words text-sm"><span className="font-medium">{run.status==='completed'?'Concluida':run.status==='failed'?'Falhou':'Em andamento'}</span> · {run.channel} · {run.input.slice(0,120)}</summary>
       <div className="space-y-2 pt-2"><p className="text-xs text-muted-foreground">{new Date(run.created_at).toLocaleString('pt-BR')} · {run.id}</p><p className="whitespace-pre-wrap break-words text-sm">{run.response || 'Aguardando resultado.'}</p>
       {run.model_trace?.length ? <div aria-label="Modelos utilizados" className="space-y-2 text-xs">
         {run.model_trace.map(trace=><div key={trace.call} className="rounded border p-2">
           <p className="break-words font-medium">Modelo: {trace.model} · {trace.provider} · nível {({simple:'simples',standard:'intermediário',complex:'complexo'} as Record<string,string>)[trace.tier] || trace.tier}</p>
           <p>{trace.reason}</p><p>Tokens de entrada: {trace.input_tokens ?? 'não informado'} · saída: {trace.output_tokens ?? 'não informado'}</p>
           <p>Chamada {trace.call}: {trace.status==='completed'?'concluída':trace.status==='failed'?'falhou':'em andamento'}</p>
         </div>)}
       </div> : <p className="text-xs text-muted-foreground">Modelo não registrado nesta execução.</p>}
       {data.actions.filter(action=>action.run_id===run.id).map(action=><pre key={action.call_id} className="max-w-full overflow-x-auto whitespace-pre-wrap break-all bg-muted p-2 text-xs">{JSON.stringify({pedido:action.command,resultado:action.result},null,2)}</pre>)}</div>
     </details>)}
   </div>
 </section>;
}
