import { describe, expect, it } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { DisparoMetrics } from './DisparoMetrics';
import { spDay, type BlastDailyStat } from '@/lib/disparo';

function stat(day: string, counts: Partial<BlastDailyStat>): BlastDailyStat {
  return {
    campaign_id: 'camp-1',
    day,
    sent: 0,
    failed: 0,
    invalid: 0,
    skipped: 0,
    ...counts,
  };
}

const hoje = spDay();
const dezDiasAtras = spDay(new Date(Date.now() - 10 * 86_400_000));
// Um dia do mês corrente que nunca é hoje: serve para provar que Mês amplia a
// janela sem depender do calendário real.
const diaDoMes =
  hoje.slice(8, 10) === '01' ? `${hoje.slice(0, 8)}02` : `${hoje.slice(0, 8)}01`;

describe('DisparoMetrics', () => {
  it('shows the loading state', () => {
    render(<DisparoMetrics stats={[]} isLoading />);

    expect(screen.getByTestId('metricas-carregando')).toBeInTheDocument();
  });

  it('says so when the period has no sends', () => {
    render(<DisparoMetrics stats={[]} isLoading={false} />);

    expect(screen.getByTestId('metricas-vazio')).toHaveTextContent('Nenhum envio neste período');
  });

  it('totals the current day and reports the success rate (BLAST-04)', () => {
    render(
      <DisparoMetrics
        stats={[
          stat(hoje, { sent: 3, failed: 1, invalid: 1 }),
          stat(dezDiasAtras, { sent: 9 }),
        ]}
        isLoading={false}
      />
    );

    // Dia = só hoje: os 9 do mês passado (fora da semana) ficam de fora.
    expect(screen.getByTestId('kpi-enviados')).toHaveTextContent('3');
    expect(screen.getByTestId('kpi-falhas')).toHaveTextContent('1');
    expect(screen.getByTestId('kpi-invalidos')).toHaveTextContent('1');
    expect(screen.getByTestId('kpi-sucesso')).toHaveTextContent('75%');
    expect(screen.getByTestId(`dia-${hoje}`)).toBeInTheDocument();
    expect(screen.queryByTestId(`dia-${dezDiasAtras}`)).not.toBeInTheDocument();
  });

  it('widens the window to the month when Mês is selected (BLAST-04)', () => {
    render(
      <DisparoMetrics
        stats={[
          stat(hoje, { sent: 3, failed: 1, invalid: 1 }),
          stat(diaDoMes, { sent: 9, failed: 1 }),
        ]}
        isLoading={false}
      />
    );

    fireEvent.click(screen.getByRole('button', { name: 'Mês' }));

    expect(screen.getByTestId('kpi-enviados')).toHaveTextContent('12');
    expect(screen.getByTestId('kpi-falhas')).toHaveTextContent('2');
    expect(screen.getByTestId(`dia-${diaDoMes}`)).toBeInTheDocument();
  });

  it('shows the week when Semana is selected, without the older days (BLAST-04)', () => {
    render(
      <DisparoMetrics
        stats={[
          stat(hoje, { sent: 3, failed: 1 }),
          stat(dezDiasAtras, { sent: 9 }),
        ]}
        isLoading={false}
      />
    );

    fireEvent.click(screen.getByRole('button', { name: 'Semana' }));

    expect(screen.getByTestId('kpi-enviados')).toHaveTextContent('3');
    expect(screen.queryByTestId(`dia-${dezDiasAtras}`)).not.toBeInTheDocument();
  });

  it('prints the counters of each day beside its bar (BLAST-04)', () => {
    render(<DisparoMetrics stats={[stat(hoje, { sent: 4, failed: 2, invalid: 1 })]} isLoading={false} />);

    expect(screen.getByTestId(`enviados-${hoje}`)).toHaveTextContent('4');
    expect(screen.getByTestId(`falhas-${hoje}`)).toHaveTextContent('2');
    expect(screen.getByTestId(`invalidos-${hoje}`)).toHaveTextContent('1');
  });

  it('marks the period control with aria-pressed', () => {
    render(<DisparoMetrics stats={[]} isLoading={false} />);

    expect(screen.getByRole('button', { name: 'Dia' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('button', { name: 'Mês' })).toHaveAttribute('aria-pressed', 'false');
  });
});
