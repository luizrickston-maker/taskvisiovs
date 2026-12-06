import { useState } from 'react';
import { ArrowLeft, Pause, Play, RotateCcw, Sparkles, XCircle } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import {
  CAMPAIGN_STATUS_META,
  RECIPIENT_STATUS_META,
  formatarDataHora,
  formatarHora,
  formatarIntervalo,
  type BlastRecipient,
  type BlastRecipientStatus,
} from '@/lib/disparo';
import type { BlastAttemptView, DisparoAcao, DisparoComProgresso } from '@/hooks/useDisparos';

interface DisparoDetailProps {
  campaign: DisparoComProgresso;
  recipients: BlastRecipient[];
  attempts: BlastAttemptView[];
  isLoading: boolean;
  actionPending: boolean;
  onAction: (action: DisparoAcao) => void;
  onBack: () => void;
}

const ATTEMPT_LABEL: Record<BlastAttemptView['status'], string> = {
  sent: 'enviada',
  failed: 'falhou',
  timeout: 'timeout',
};

const FILTROS: Array<{ id: BlastRecipientStatus | 'todos'; label: string }> = [
  { id: 'todos', label: 'Todos' },
  { id: 'pending', label: 'Pendentes' },
  { id: 'sent', label: 'Enviados' },
  { id: 'failed', label: 'Falhas' },
  { id: 'invalid', label: 'Inválidos' },
];

export function DisparoDetail({
  campaign,
  recipients,
  attempts,
  isLoading,
  actionPending,
  onAction,
  onBack,
}: DisparoDetailProps) {
  const [filtro, setFiltro] = useState<BlastRecipientStatus | 'todos'>('todos');
  const meta = CAMPAIGN_STATUS_META[campaign.status];
  const falhas = campaign.progress.failed;
  const podeAcao = campaign.status === 'running' || campaign.status === 'paused' || campaign.status === 'draft';

  const attemptsByRecipient = attempts.reduce<Record<string, BlastAttemptView[]>>(
    (byRecipient, attempt) => {
      const list = byRecipient[attempt.recipient_id] ?? [];
      list.push(attempt);
      byRecipient[attempt.recipient_id] = list;
      return byRecipient;
    },
    {}
  );

  const visiveis = filtro === 'todos' ? recipients : recipients.filter((row) => row.status === filtro);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-1">
          <Button type="button" variant="ghost" size="sm" onClick={onBack}>
            <ArrowLeft className="mr-2 h-4 w-4" /> Voltar
          </Button>
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-xl font-semibold">{campaign.name}</h2>
            <span className={`rounded-full border px-2 py-0.5 text-xs ${meta.className}`}>
              {meta.label}
            </span>
          </div>
          <p className="text-sm text-muted-foreground">
            {formatarHora(campaign.window_start)}–{formatarHora(campaign.window_end)} · intervalo{' '}
            {formatarIntervalo(campaign.interval_seconds)} · limite diário {campaign.daily_limit} ·{' '}
            {campaign.progress.sent}/{campaign.progress.total} enviados
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          {campaign.status === 'running' && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={actionPending}
              onClick={() => onAction('pause')}
            >
              <Pause className="mr-2 h-4 w-4" /> Pausar
            </Button>
          )}
          {(campaign.status === 'paused' || campaign.status === 'draft') && (
            <Button
              type="button"
              size="sm"
              disabled={actionPending}
              onClick={() => onAction('resume')}
            >
              <Play className="mr-2 h-4 w-4" /> {campaign.status === 'draft' ? 'Iniciar' : 'Retomar'}
            </Button>
          )}
          {falhas > 0 && campaign.status !== 'cancelled' && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={actionPending}
              onClick={() => onAction('retry')}
              data-testid="reenviar-falhas"
            >
              <RotateCcw className="mr-2 h-4 w-4" /> Reenviar {falhas} falha(s)
            </Button>
          )}
          {podeAcao && (
            <Button
              type="button"
              variant="destructive"
              size="sm"
              disabled={actionPending}
              onClick={() => onAction('cancel')}
            >
              <XCircle className="mr-2 h-4 w-4" /> Cancelar
            </Button>
          )}
        </div>
      </div>

      <Card>
        <CardHeader className="flex-row items-center justify-between space-y-0">
          <CardTitle className="text-base">Fila</CardTitle>
          <div className="flex flex-wrap gap-1">
            {FILTROS.map((item) => (
              <button
                key={item.id}
                type="button"
                aria-pressed={filtro === item.id}
                onClick={() => setFiltro(item.id)}
                className={`rounded-md border px-2.5 py-1 text-xs ${
                  filtro === item.id
                    ? 'border-primary bg-primary/10 text-primary'
                    : 'border-border text-muted-foreground'
                }`}
              >
                {item.label}
              </button>
            ))}
          </div>
        </CardHeader>
        <CardContent>
          {isLoading ? (
            <p className="text-sm text-muted-foreground">Carregando fila…</p>
          ) : visiveis.length === 0 ? (
            <p className="text-sm text-muted-foreground" data-testid="fila-vazia">
              Nenhum destinatário neste filtro.
            </p>
          ) : (
            <ul className="divide-y divide-border/50">
              {visiveis.map((row) => {
                const status = RECIPIENT_STATUS_META[row.status];
                return (
                  <li key={row.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                    <div className="space-y-0.5">
                      <p className="text-sm tabular-nums">{row.phone}</p>
                      {row.error && <p className="text-xs text-red-500">{row.error}</p>}
                      {row.message_final && (
                        <p
                          className="max-w-xl truncate text-xs text-muted-foreground"
                          data-testid={`mensagem-${row.id}`}
                        >
                          {row.message_final}
                        </p>
                      )}
                      {(attemptsByRecipient[row.id] ?? []).map((attempt) => (
                        <p
                          key={attempt.id}
                          className="text-xs text-muted-foreground"
                          data-testid={`tentativa-${attempt.id}`}
                        >
                          {formatarDataHora(attempt.created_at)} · {ATTEMPT_LABEL[attempt.status]}
                          {attempt.detail ? ` — ${attempt.detail}` : ''}
                        </p>
                      ))}
                    </div>
                    <div className="flex items-center gap-3 text-xs text-muted-foreground">
                      {row.ai_fallback && (
                        <span
                          className="flex items-center gap-1 text-violet-600"
                          title="IA indisponível: saiu a mensagem base"
                        >
                          <Sparkles className="h-3 w-3" aria-hidden="true" /> base
                        </span>
                      )}
                      <span className="tabular-nums">{formatarDataHora(row.sent_at)}</span>
                      <span className={`rounded-full border px-2 py-0.5 ${status.className}`}>
                        {status.label}
                      </span>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
