import { CheckCircle2, Loader2, Palette } from 'lucide-react';
import { useCanvaConnection } from '@/hooks/useCanvaConnection';
import { CanvaSetup } from './CanvaSetup';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';

export function CanvaConnectionCard() {
  const connection = useCanvaConnection();
  const data = connection.data;
  const connected = data?.configured && data.status === 'connected';
  return (
    <Card className="flex-1">
      <CardHeader>
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-violet-500/10 text-violet-500"><Palette className="h-5 w-5" aria-hidden="true" /></div>
          <Badge variant="outline">{connection.isLoading ? 'Verificando' : connection.error ? 'Falha na verificação' : connected ? 'Conectado' : !data?.configured ? 'Configuração pendente' : data.status === 'requires_reconnect' ? 'Reconectar' : 'Não conectado'}</Badge>
        </div>
        <CardTitle className="text-base">Canva</CardTitle>
        <CardDescription>Criação, edição e organização de designs com IA.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {connection.isLoading ? <p role="status" className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" /> Verificando conexão com o Canva</p> : connection.error ? (
          <><p role="alert" className="text-sm text-destructive">Não foi possível verificar a conexão Canva.</p><Button variant="outline" onClick={connection.retry}>Tentar novamente</Button><CanvaSetup /></>
        ) : data?.configured ? (
          <>
            <p className="text-sm text-muted-foreground">{connected ? 'Conta autorizada. As ferramentas MCP estão disponíveis para configurar novos fluxos.' : 'Autorize sua conta Canva para conectar suas ferramentas MCP.'}</p>
            {connected && <p className="flex items-center gap-2 text-sm"><CheckCircle2 className="h-4 w-4 text-green-500" aria-hidden="true" /> {data.tools.length} ferramentas descobertas</p>}
            {connected && <details className="rounded-lg border p-3 text-sm"><summary className="cursor-pointer font-medium">Ferramentas disponíveis</summary><ul className="mt-2 max-h-48 space-y-1 overflow-y-auto text-muted-foreground">{data.tools.map(tool => <li className="break-words" key={tool.name}>{tool.name}</li>)}</ul></details>}
            <div className="flex flex-wrap gap-2">
              {!connected && <Button disabled={connection.actionPending} onClick={() => connection.act('start')}>{connection.actionPending ? 'Aguarde...' : data.status === 'requires_reconnect' ? 'Reconectar Canva' : 'Conectar Canva'}</Button>}
              {(connected || data.status === 'requires_reconnect') && <Button variant="outline" disabled={connection.actionPending} onClick={() => connection.act('check')}>Verificar conexão</Button>}
              {(connected || data.status === 'requires_reconnect') && <Button variant="ghost" disabled={connection.actionPending} onClick={() => connection.act('disconnect')}>Desconectar Canva</Button>}
            </div>
          </>
        ) : <><p className="text-sm text-muted-foreground">Configure o aplicativo Canva no servidor para habilitar a autorização da conta.</p><CanvaSetup /></>}
        {connection.actionError && <p role="alert" className="text-sm text-destructive">{connection.actionError.message}</p>}
      </CardContent>
    </Card>
  );
}
