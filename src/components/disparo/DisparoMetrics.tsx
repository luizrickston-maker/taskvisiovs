import { useState } from 'react';
import { AlertTriangle, CheckCircle2, Send, XCircle } from 'lucide-react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import {
  filtrarPorPeriodo,
  janelaDoPeriodo,
  percent,
  somar,
  taxaSucesso,
  type BlastDailyStat,
  type BlastPeriod,
} from '@/lib/disparo';

interface DisparoMetricsProps {
  stats: BlastDailyStat[];
  isLoading: boolean;
}

const PERIODOS: BlastPeriod[] = ['dia', 'semana', 'mes'];
const PERIODO_LABEL: Record<BlastPeriod, string> = { dia: 'Dia', semana: 'Semana', mes: 'Mês' };

/**
 * Cores dos dados: um único azul para a magnitude (enviados) e o vermelho de
 * estado para falhas, sempre com rótulo ao lado — o número nunca depende da
 * cor para ser lido. Validação do par em modo escuro: ΔE 26.8 (CVD) e 33.5
 * (visão normal), contraste >= 3:1.
 */
const BAR_COLOR = '#338ced';
const FAIL_COLOR = '#dc3c3d';

function formatarDia(day: string): string {
  const [y, m, d] = day.split('-');
  return `${d}/${m}/${y.slice(2)}`;
}

export function DisparoMetrics({ stats, isLoading }: DisparoMetricsProps) {
  const [periodo, setPeriodo] = useState<BlastPeriod>('dia');
  const linhas = filtrarPorPeriodo(stats, periodo);
  const totais = somar(linhas);
  const sucesso = taxaSucesso(totais);
  const { inicio, fim } = janelaDoPeriodo(periodo);
  const maximo = Math.max(1, ...linhas.map((row) => Number(row.sent ?? 0)));

  if (isLoading) {
    return (
      <p className="text-sm text-muted-foreground" data-testid="metricas-carregando">
        Carregando métricas…
      </p>
    );
  }

  return (
    <Card>
      <CardHeader className="flex-row items-start justify-between gap-4 space-y-0">
        <div>
          <CardTitle className="text-base">Métricas</CardTitle>
          <CardDescription>
            {formatarDia(inicio)} – {formatarDia(fim)} · fuso de Brasília
          </CardDescription>
        </div>
        <div className="flex gap-1" role="group" aria-label="Período">
          {PERIODOS.map((item) => (
            <button
              key={item}
              type="button"
              aria-pressed={periodo === item}
              onClick={() => setPeriodo(item)}
              className={`rounded-md border px-3 py-1 text-xs ${
                periodo === item
                  ? 'border-primary bg-primary/10 text-primary'
                  : 'border-border text-muted-foreground'
              }`}
            >
              {PERIODO_LABEL[item]}
            </button>
          ))}
        </div>
      </CardHeader>

      <CardContent className="space-y-6">
        <dl className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <div className="rounded-lg border p-3">
            <dt className="flex items-center gap-1.5 text-xs text-muted-foreground">
              <Send className="h-3.5 w-3.5" aria-hidden="true" /> Enviados
            </dt>
            <dd className="mt-1 text-2xl font-semibold" data-testid="kpi-enviados">
              {totais.sent}
            </dd>
          </div>

          <div className="rounded-lg border p-3">
            <dt className="flex items-center gap-1.5 text-xs text-muted-foreground">
              <XCircle className="h-3.5 w-3.5" style={{ color: FAIL_COLOR }} aria-hidden="true" />{' '}
              Falhas
            </dt>
            <dd className="mt-1 text-2xl font-semibold" data-testid="kpi-falhas">
              {totais.failed}
            </dd>
          </div>

          <div className="rounded-lg border p-3">
            <dt className="flex items-center gap-1.5 text-xs text-muted-foreground">
              <AlertTriangle className="h-3.5 w-3.5 text-amber-500" aria-hidden="true" />{' '}
              Inválidos
            </dt>
            <dd className="mt-1 text-2xl font-semibold" data-testid="kpi-invalidos">
              {totais.invalid}
            </dd>
          </div>

          <div className="rounded-lg border p-3">
            <dt className="flex items-center gap-1.5 text-xs text-muted-foreground">
              <CheckCircle2 className="h-3.5 w-3.5 text-green-500" aria-hidden="true" /> Sucesso
            </dt>
            <dd className="mt-1 text-2xl font-semibold" data-testid="kpi-sucesso">
              {percent(sucesso)}
            </dd>
          </div>
        </dl>

        {linhas.length === 0 ? (
          <p className="text-sm text-muted-foreground" data-testid="metricas-vazio">
            Nenhum envio neste período.
          </p>
        ) : (
          <table className="w-full text-sm">
            <caption className="sr-only">Envios por dia no período selecionado</caption>
            <thead>
              <tr className="border-b text-left text-xs text-muted-foreground">
                <th scope="col" className="py-2 font-medium">
                  Dia
                </th>
                <th scope="col" className="py-2 font-medium">
                  Enviados
                </th>
                <th scope="col" className="py-2 text-right font-medium">
                  Falhas
                </th>
                <th scope="col" className="py-2 text-right font-medium">
                  Inválidos
                </th>
              </tr>
            </thead>
            <tbody>
              {linhas.map((row) => (
                <tr key={row.day} className="border-b border-border/50" data-testid={`dia-${row.day}`}>
                  <td className="py-2 tabular-nums">{formatarDia(row.day)}</td>
                  <td className="py-2">
                    <div className="flex items-center gap-2">
                      <span
                        className="h-2 rounded-sm"
                        style={{
                          width: `${Math.max(4, (Number(row.sent) / maximo) * 72)}px`,
                          backgroundColor: BAR_COLOR,
                        }}
                        aria-hidden="true"
                      />
                      <span className="tabular-nums" data-testid={`enviados-${row.day}`}>
                        {Number(row.sent)}
                      </span>
                    </div>
                  </td>
                  <td
                    className="py-2 text-right tabular-nums"
                    style={{ color: Number(row.failed) > 0 ? FAIL_COLOR : undefined }}
                    data-testid={`falhas-${row.day}`}
                  >
                    {Number(row.failed)}
                  </td>
                  <td className="py-2 text-right tabular-nums" data-testid={`invalidos-${row.day}`}>
                    {Number(row.invalid)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </CardContent>
    </Card>
  );
}
