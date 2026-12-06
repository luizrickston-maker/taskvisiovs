import { useMemo, useState } from 'react';
import { ShieldAlert } from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { useWorkspaceAdmin } from '@/hooks/useWorkspaceAdmin';
import {
  useDisparoAcao,
  useDisparoAttempts,
  useDisparoRecipients,
  useDisparoStats,
  useDisparos,
  usePreviewAi,
  useStartDisparo,
  useWorkspaceId,
  type DisparoComProgresso,
} from '@/hooks/useDisparos';
import { DisparoForm } from '@/components/disparo/DisparoForm';
import { DisparoList } from '@/components/disparo/DisparoList';
import { DisparoDetail } from '@/components/disparo/DisparoDetail';
import { DisparoMetrics } from '@/components/disparo/DisparoMetrics';
import { filtrarPorPeriodo, spDay } from '@/lib/disparo';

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

  const workspaceQuery = useWorkspaceId();
  const workspaceId = workspaceQuery.data ?? undefined;

  const disparosQuery = useDisparos(canManage ? workspaceId : undefined);
  const statsQuery = useDisparoStats(canManage ? workspaceId : undefined);

  const [selecionado, setSelecionado] = useState<DisparoComProgresso | null>(null);
  const recipientsQuery = useDisparoRecipients(selecionado?.id);
  const attemptsQuery = useDisparoAttempts(selecionado?.id);

  const start = useStartDisparo();
  const preview = usePreviewAi();
  const acao = useDisparoAcao();

  // Enviados hoje por campanha: o dia de Brasília que a view já agrupa.
  const enviadosHoje = useMemo(() => {
    const hoje = filtrarPorPeriodo(statsQuery.data ?? [], 'dia', spDay());
    const porCampanha: Record<string, number> = {};
    for (const row of hoje) porCampanha[row.campaign_id] = Number(row.sent ?? 0);
    return porCampanha;
  }, [statsQuery.data]);

  if (!admin.isLoading && !canManage) {
    return (
      <div className="mx-auto max-w-6xl space-y-8 p-4 md:p-6">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Disparo</h1>
          <p className="text-sm text-muted-foreground">
            Envie mensagens em fila com limite diário, janela de horário e relatório de sucesso e
            falhas.
          </p>
        </div>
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
      </div>
    );
  }

  const selecionadoAtual = selecionado
    ? (disparosQuery.data?.find((item) => item.id === selecionado.id) ?? selecionado)
    : null;

  return (
    <div className="mx-auto max-w-6xl space-y-8 p-4 md:p-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Disparo</h1>
        <p className="text-sm text-muted-foreground">
          Envie mensagens em fila com limite diário, janela de horário e relatório de sucesso e
          falhas.
        </p>
      </div>

      {!workspaceId && !workspaceQuery.isError && (
        <p className="text-sm text-muted-foreground">Carregando workspace…</p>
      )}

      {workspaceId && (
        <>
          {selecionadoAtual ? (
            <DisparoDetail
              campaign={selecionadoAtual}
              recipients={recipientsQuery.data ?? []}
              attempts={attemptsQuery.data ?? []}
              isLoading={recipientsQuery.isLoading}
              actionPending={acao.isPending}
              onAction={(action) => acao.mutate({ campaign: selecionadoAtual, action })}
              onBack={() => setSelecionado(null)}
            />
          ) : (
            <div className="space-y-8">
              <DisparoForm
                workspaceId={workspaceId}
                isPending={start.isPending}
                previewPending={preview.isPending}
                preview={preview.data ?? null}
                onSubmit={(payload) => start.mutate(payload)}
                onPreview={(payload) => preview.mutate(payload)}
              />

              <section aria-labelledby="lista-disparos" className="space-y-4">
                <h2 id="lista-disparos" className="text-lg font-semibold">
                  Seus disparos
                </h2>
                <DisparoList
                  disparos={disparosQuery.data ?? []}
                  enviadosHoje={enviadosHoje}
                  isLoading={disparosQuery.isLoading}
                  onSelect={setSelecionado}
                />
              </section>

              <DisparoMetrics stats={statsQuery.data ?? []} isLoading={statsQuery.isLoading} />
            </div>
          )}
        </>
      )}
    </div>
  );
}
