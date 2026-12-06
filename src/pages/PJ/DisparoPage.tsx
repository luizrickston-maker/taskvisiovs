import { ShieldAlert } from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { useWorkspaceAdmin } from '@/hooks/useWorkspaceAdmin';

/**
 * Disparo: envio em fila pela agzap, com limite diário, janela de horário,
 * intervalo entre mensagens, opção de personalização por IA e métrica de
 * sucesso e falha.
 *
 * A cerca é a mesma de Automações (MENU-01): só admin de workspace.
 *
 * SPEC_DEVIATION: a spec diz que a rota "responde 403" para não admin. Numa SPA
 * a rota renderiza, então a recusa é o estado "Sem acesso" abaixo — nenhum
 * controle de disparo é montado, e as Edge Functions respondem 403 de verdade
 * em quem tenta começar um disparo. Reason: React Router não tem status HTTP
 * por rota.
 */
export default function DisparoPage() {
  const admin = useWorkspaceAdmin();
  const canManage = admin.data === true;

  return (
    <div className="mx-auto max-w-6xl space-y-8 p-4 md:p-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Disparo</h1>
        <p className="text-sm text-muted-foreground">
          Envie mensagens em fila com limite diário, janela de horário e relatório de sucesso e
          falhas.
        </p>
      </div>

      {!admin.isLoading && !canManage && (
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <ShieldAlert className="h-4 w-4 text-amber-500" /> Sem acesso
            </CardTitle>
            <CardContent className="text-sm text-muted-foreground">
              Só administradores do workspace podem disparar mensagens.
            </CardContent>
          </CardHeader>
        </Card>
      )}

      {canManage && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Painel de disparos</CardTitle>
          </CardHeader>
          <CardContent className="text-sm text-muted-foreground">
            Lista, formulário, fila e métricas entram nas próximas etapas.
          </CardContent>
        </Card>
      )}
    </div>
  );
}
