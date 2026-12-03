import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { useAuthContext } from '@/contexts/AuthContext';
import { CANVA_OAUTH_KEY, invokeCanva, type CanvaConnection } from '@/hooks/useCanvaConnection';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Loader2 } from 'lucide-react';

async function complete(params: URLSearchParams, userId: string) {
  const raw = sessionStorage.getItem(CANVA_OAUTH_KEY);
  let stored: { state?: string; userId?: string; workspaceId?: string } | null = null;
  try { stored = raw ? JSON.parse(raw) : null; } catch { /* Invalid browser state is refused below. */ }
  if (!stored?.state || stored.state !== params.get('state') || stored.userId !== userId || !stored.workspaceId) throw new Error('Autorização inválida ou iniciada em outra conta. Conecte novamente.');
  sessionStorage.removeItem(CANVA_OAUTH_KEY);
  // Remove the authorization code from history once captured by this page.
  window.history.replaceState(window.history.state, '', window.location.pathname);
  if (params.get('error')) throw new Error('A autorização do Canva foi cancelada. Você pode tentar conectar novamente.');
  const code = params.get('code');
  if (!code) throw new Error('Código de autorização ausente. Conecte novamente.');
  const data = await invokeCanva<CanvaConnection>({ action: 'complete', state: stored.state, code, workspace_id: stored.workspaceId });
  if (data.status !== 'connected') throw new Error('O Canva não confirmou a conexão. Conecte novamente.');
  return data;
}

export default function CanvaCallbackPage() {
  const auth = useAuthContext();
  const userId = auth.user?.id;
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const client = useQueryClient();
  const execution = useRef<{ userId: string; promise: Promise<CanvaConnection> } | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (auth.loading || !userId) return;
    let active = true;
    // StrictMode effect replay observes the same promise, never a second exchange.
    if (execution.current?.userId !== userId) execution.current = { userId, promise: complete(params, userId) };
    execution.current.promise.then(async () => {
      if (!active) return;
      await client.invalidateQueries({ queryKey: ['canva-connection', userId] });
      if (active) navigate('/pj/automacoes', { replace: true });
    }).catch((failure: unknown) => { if (active) setError(failure instanceof Error ? failure.message : 'Não foi possível conectar o Canva.'); });
    return () => { active = false; };
  }, [auth.loading, userId, params, client, navigate]);

  const signedOut = !auth.loading && !auth.user;
  return (
    <main className="flex min-h-screen items-center justify-center bg-background p-4">
      <Card className="w-full max-w-md">
        <CardHeader><CardTitle>Conexão com o Canva</CardTitle></CardHeader>
        <CardContent className="space-y-4">
          {error ? <p role="alert" className="text-sm text-destructive">{error}</p> : signedOut ? <p className="text-sm">Entre na mesma conta que iniciou a conexão e tente conectar o Canva novamente.</p> : <p role="status" className="flex items-center gap-2 text-sm"><Loader2 className="h-4 w-4 animate-spin" /> Confirmando autorização e ferramentas MCP...</p>}
          {(error || signedOut) && <Button asChild variant="outline"><Link to={signedOut ? '/auth' : '/pj/automacoes'}>{signedOut ? 'Entrar na conta' : 'Voltar para Automações'}</Link></Button>}
        </CardContent>
      </Card>
    </main>
  );
}
