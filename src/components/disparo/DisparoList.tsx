import { Inbox, Send } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Progress } from '@/components/ui/progress';
import {
  CAMPAIGN_STATUS_META,
  formatarHora,
  formatarIntervalo,
} from '@/lib/disparo';
import type { DisparoComProgresso } from '@/hooks/useDisparos';

interface DisparoListProps {
  disparos: DisparoComProgresso[];
  /** Enviados hoje por campanha (dia de Brasília), vindo de blast_daily_stats. */
  enviadosHoje: Record<string, number>;
  isLoading: boolean;
  onSelect: (campaign: DisparoComProgresso) => void;
}

export function DisparoList({ disparos, enviadosHoje, isLoading, onSelect }: DisparoListProps) {
  if (isLoading) {
    return (
      <p className="text-sm text-muted-foreground" data-testid="lista-carregando">
        Carregando disparos…
      </p>
    );
  }

  if (disparos.length === 0) {
    return (
      <div
        className="flex flex-col items-center gap-2 rounded-lg border border-dashed px-4 py-10 text-center"
        data-testid="lista-vazia"
      >
        <Inbox className="h-6 w-6 text-muted-foreground" />
        <p className="text-sm font-medium">Nenhum disparo ainda</p>
        <p className="text-sm text-muted-foreground">
          Use o formulário acima para criar o primeiro.
        </p>
      </div>
    );
  }

  return (
    <ul className="space-y-3">
      {disparos.map((campaign) => {
        const meta = CAMPAIGN_STATUS_META[campaign.status];
        const total = campaign.progress.total;
        const enviados = campaign.progress.sent;
        const percentual = total === 0 ? 0 : Math.round((enviados / total) * 100);
        const hoje = enviadosHoje[campaign.id] ?? 0;

        return (
          <li key={campaign.id}>
            <Card>
              <CardContent className="flex flex-wrap items-center justify-between gap-4 py-4">
                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="truncate font-medium">{campaign.name}</p>
                    <span
                      className={`rounded-full border px-2 py-0.5 text-xs ${meta.className}`}
                      data-testid={`status-${campaign.id}`}
                    >
                      {meta.label}
                    </span>
                    {campaign.use_ai && (
                      <span className="rounded-full border border-violet-500/30 bg-violet-500/10 px-2 py-0.5 text-xs text-violet-600">
                        com IA
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-muted-foreground">
                    {formatarHora(campaign.window_start)}–{formatarHora(campaign.window_end)} ·
                    intervalo {formatarIntervalo(campaign.interval_seconds)} · limite diário{' '}
                    {campaign.daily_limit}
                  </p>
                  <div className="flex items-center gap-2">
                    <Progress value={percentual} className="h-1.5 w-40" aria-hidden="true" />
                    <span className="text-xs text-muted-foreground" data-testid={`progresso-${campaign.id}`}>
                      {enviados}/{total} enviados
                    </span>
                  </div>
                  <p className="text-xs text-muted-foreground">
                    <span data-testid={`pendentes-${campaign.id}`}>{campaign.progress.pending}</span>{' '}
                    pendente(s) ·{' '}
                    <span data-testid={`falhas-${campaign.id}`}>{campaign.progress.failed}</span>{' '}
                    falha(s) ·{' '}
                    <span data-testid={`invalidos-${campaign.id}`}>{campaign.progress.invalid}</span>{' '}
                    inválido(s)
                  </p>
                </div>

                <div className="flex items-center gap-4">
                  <div className="text-right">
                    <p className="text-sm font-medium" data-testid={`hoje-${campaign.id}`}>
                      {hoje}/{campaign.daily_limit}
                    </p>
                    <p className="text-xs text-muted-foreground">enviados hoje</p>
                  </div>
                  <Button size="sm" variant="outline" onClick={() => onSelect(campaign)}>
                    <Send className="mr-2 h-4 w-4" /> Abrir
                  </Button>
                </div>
              </CardContent>
            </Card>
          </li>
        );
      })}
    </ul>
  );
}
